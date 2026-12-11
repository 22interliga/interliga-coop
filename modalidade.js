/* ============================================================
   MODALIDADE OPERACIONAL — CMD002 seção 12.
   Permite trocar, por dia, como a saída dos veículos é liberada:

   - Normal:       sai no intervalo programado (comportamento original).
   - Alta demanda: sai por lotação, sem esperar o intervalo normal.
   - Mista:        sai por lotação OU horário programado, o que vier primeiro.
   - Especial:     verão/Carnaval/feriados/eventos — mesma mecânica de
                   "liberar saída", só muda o rótulo para fins de relatório.

   A troca de modalidade NUNCA reconstrói nem sobrescreve a fila (usa
   FILA.build, que desde o CMD002 é idempotente) — é só um rótulo do dia
   que muda o que o botão "Lotação atingida" e os paineis mostram.

   "Liberar saída" marca paradas[0].real com o horário efetivo, sem exigir
   contagem de passageiros (ocupação é opcional). Como simulador.js já usa
   paradas[0].real como base do desvio propagado para as paradas seguintes,
   o trecho fiscalizado A→B passa a contar a partir da saída EFETIVA
   automaticamente, sem nenhuma mudança na lógica de telemetria/penalidade.
   ============================================================ */
(function(){
  const OPCOES = ["Normal","Alta demanda","Mista","Especial"];
  const colModalidade = "modalidade_dia";
  const colLiberacoes = "liberacoes";

  async function get(dateStr){
    const reg = await DB.get(colModalidade, dateStr);
    return reg?.modalidade || "Normal";
  }

  async function set(dateStr, modalidade, userId){
    if(!OPCOES.includes(modalidade)) throw new Error("Modalidade inválida: "+modalidade);
    await DB.put(colModalidade, { id: dateStr, modalidade, alteradoPor:userId||"", ts:Date.now() });
    if(typeof logAuditAction === "function") await logAuditAction("Modalidade operacional alterada", `${dateStr}: ${modalidade}`);
    return modalidade;
  }

  function horaAgora(){
    const d = new Date();
    return String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
  }

  // Libera a saída de um veículo imediatamente — botão "Lotação atingida".
  // Idempotente por padrão: se já tem horário real registrado, não
  // sobrescreve (evita duplicidade por clique duplo/concorrência); só troca
  // com forcar:true (correção manual deliberada).
  async function liberarSaida(dateStr, veiculoId, { motivo, responsavelId, ocupacao, forcar } = {}){
    const fila = await FILA.get(dateStr);
    const row = fila.find(f => f.veiculoId === veiculoId);
    if(!row) return { ok:false, erro:"Veículo não está na fila de "+dateStr };
    const p0 = row.paradas[0];
    if(p0.real && !forcar){
      return { ok:false, jaLiberado:true, horario:p0.real };
    }
    const hora = horaAgora();
    p0.real = hora;
    if(!p0.registros) p0.registros = [];
    await FILA.saveRow(dateStr, row);

    const modalidade = await get(dateStr);
    const reg = {
      id: DB.uid(), data: dateStr, veiculoId, horario: hora,
      motivo: motivo || "Lotação atingida", responsavelId: responsavelId || "",
      modalidade, ocupacaoInformada: (ocupacao===undefined||ocupacao===null||ocupacao==="") ? null : Number(ocupacao),
      ts: Date.now(),
    };
    await DB.put(colLiberacoes, reg);
    if(typeof logAuditAction === "function") await logAuditAction("Saída liberada", `${veiculoId} às ${hora} (${reg.motivo}, modalidade ${modalidade})`);
    return { ok:true, registro:reg };
  }

  // Indicadores simples do dia: viagens realizadas, intervalo médio efetivo
  // entre liberações consecutivas, ocupação média (só quando informada).
  async function indicadores(dateStr){
    const [fila, liberacoesTodas] = await Promise.all([FILA.get(dateStr), DB.all(colLiberacoes)]);
    const doDia = liberacoesTodas.filter(l => l.data === dateStr).sort((a,b)=>T.toMin(a.horario)-T.toMin(b.horario));
    const viagensRealizadas = fila.filter(f => f.paradas[0].real).length;

    const intervalos = [];
    for(let i=1;i<doDia.length;i++) intervalos.push(T.toMin(doDia[i].horario) - T.toMin(doDia[i-1].horario));
    const intervaloMedioMin = intervalos.length
      ? Math.round(intervalos.reduce((a,b)=>a+b,0)/intervalos.length)
      : null;

    const comOcupacao = doDia.filter(l => l.ocupacaoInformada != null);
    const ocupacaoMedia = comOcupacao.length
      ? Math.round(comOcupacao.reduce((a,b)=>a+b.ocupacaoInformada,0)/comOcupacao.length*10)/10
      : null;

    return {
      modalidade: await get(dateStr),
      totalFrotaDia: fila.length,
      viagensRealizadas,
      viagensConcluidas: fila.reduce((total,f)=>total+(f.historicoViagens||[]).length+
        Number(f.paradas.length>0 && f.paradas.every(p=>p.real)),0),
      liberacoesManuais: doDia.length,
      intervaloMedioMin,
      ocupacaoMedia,
    };
  }

  async function autorizarLotacao(data, veiculoId, responsavelId, ocupacao, justificativa=""){
    const erro = mensagem => ({ok:false,erro:mensagem});
    const fila = await FILA.get(data);
    const row = fila.find(f=>f.veiculoId===veiculoId);
    if(!row || row.paradas[0].real) return erro("Viagem indisponível para liberação.");
    const modalidade = await get(data);
    const agora = T.now();
    if(modalidade==="Normal" && agora<T.toMin(row.paradas[0].previsto) && !justificativa.trim())
      return erro("Saída antecipada exige justificativa.");
    if(modalidade!=="Normal"){
      const v = await DB.get("veiculos",veiculoId);
      if(!Number.isInteger(ocupacao) || ocupacao<=0 || ocupacao!==Number(v?.capacidade))
        return erro("Informe a lotação correspondente à capacidade autorizada.");
      const primeira = fila.filter(f=>FILA.sentido(f)===FILA.sentido(row) && !f.paradas[0].real && !["cancelada","nao-realizada"].includes(f.status))
        .sort((a,b)=>a.filaPosicao-b.filaPosicao)[0];
      if(primeira?.id!==row.id) return erro("Aguarde a posição do veículo na fila.");
      const intervalo = COOP.INTERVALO_MIN_LOTACAO ?? 3;
      if(fila.some(f=>FILA.sentido(f)===FILA.sentido(row) && f.paradas[0].real && agora-T.toMin(f.paradas[0].real)<intervalo))
        return erro("Aguarde o intervalo mínimo entre partidas.");
    }
    row.liberacao = {horario:T.toHHMM(agora),responsavelId,ocupacao,justificativa};
    row.status = "liberada";
    await FILA.saveRow(data,row);
    await window.logAuditAction?.("Saída autorizada", `${data} ${veiculoId} ${justificativa}`);
    return {ok:true,registro:row.liberacao};
  }

  async function iniciarViagem(data, veiculoId, motoristaId){
    const erro = mensagem => ({ok:false,erro:mensagem});
    const sessao = await Sessoes.ativaPara(veiculoId);
    if(sessao?.motoristaId!==motoristaId || !(await Condutores.podeConduzir(veiculoId,motoristaId)))
      return erro("Assuma um veículo autorizado antes de iniciar.");
    const agora = new Date();
    const turnos = await Turnos.listar(veiculoId);
    if(!turnos.some(t=>t.motoristaId===motoristaId && new Date(t.inicio)<=agora && agora<new Date(t.fim)))
      return erro("Você precisa de um turno válido programado pelo responsável.");
    const row = (await FILA.get(data)).find(f=>f.veiculoId===veiculoId);
    if(!row?.liberacao || data!==T.today()) return erro("Aguarde a liberação da Operação.");
    return liberarSaida(data,veiculoId,{motivo:"Início de viagem",responsavelId:motoristaId});
  }

  window.Modalidade = { OPCOES, get, set, liberarSaida, indicadores, autorizarLotacao, iniciarViagem };
})();
