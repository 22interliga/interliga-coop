/* ============================================================
   SIMULADOR — motor de telemetria simulada (CMD001-B).

   ⚠️ Posição SIMULADA, nunca GPS real. Toda amostra sai com
   origem:'simulacao', o que faz Telemetria.classificarLocalizacao
   (política aprovada no CMD001-A) devolver sempre 'simulacao' —
   por design, pra nunca poder ser confundida com rastreamento real
   validado. Antes de qualquer app de motorista enviar coordenadas
   reais, este arquivo não deve ser usado para decidir nada
   operacional sozinho.

   A posição é uma função pura do horário (agora) contra a escala
   (fila do dia) e as coordenadas da rota — por isso todas as abas
   abertas (admin, presidencial, operação, TV, proprietário) chegam
   ao mesmo resultado no mesmo instante, sem precisar de um servidor
   real por trás. Cada aba grava amostras no DB (localStorage/Firestore,
   conforme config.js) na cadência adaptativa aprovada
   (Telemetria.intervaloEnvioMs), simulando o que seria o envio real
   do app do motorista — isso é o que alimenta a fiscalização digital
   automática (penalidades.js).
   ============================================================ */
(function(){
  const R_TERRA_KM = 6371;
  function haversineKm(a,b){
    const toRad = d => d*Math.PI/180;
    const dLat = toRad(b.lat-a.lat), dLng = toRad(b.lng-a.lng);
    const s = Math.sin(dLat/2)**2 + Math.cos(toRad(a.lat))*Math.cos(toRad(b.lat))*Math.sin(dLng/2)**2;
    return 2*R_TERRA_KM*Math.asin(Math.sqrt(s));
  }
  function lerp(a,b,f){ return a+(b-a)*f; }

  function horaEpoch(dateStr, hhmm){
    const [h,m] = String(hhmm||"00:00").split(":").map(Number);
    const d = new Date(dateStr+"T00:00:00");
    d.setHours(h, m, 0, 0);
    return d.getTime();
  }

  // Posição pura: dado o estado da fila (previsto/real de cada parada) e a
  // rota com coordenadas, devolve onde o veículo "está" agora, sem efeitos
  // colaterais e sem depender de nenhuma amostra anterior salva.
  //
  // Regra: na ausência de check-in do fiscal (parada.real), assume que o
  // veículo está seguindo o horário previsto — é exatamente isso que GPS real
  // mostraria por padrão. `real`, quando existe, é a correção oficial do
  // fiscal e vale mais que o previsto a partir daquele ponto. Sem isso, o
  // veículo ficava preso em "aguardando" pra sempre até alguém dar baixa
  // manual, mesmo com a simulação de telemetria ativa.
  //
  // Os horários efetivos (tempos) propagam o atraso/adiantamento do último
  // check-in real para as paradas seguintes ainda não confirmadas (preserva
  // o espaçamento original entre elas) e nunca retrocedem em relação à
  // parada anterior — sem isso, um atraso grande registrado pelo fiscal numa
  // parada cedo fazia os `previsto` (menores) das paradas seguintes parecerem
  // todos já ultrapassados, e o veículo pulava direto para "finalizado".
  // CMD005-G: `percurso` (opcional, [[lat,lng],…] no sentido da viagem) é a
  // MESMA linha desenhada no mapa; com ele o veículo avança sobre o trajeto,
  // por distância, em vez de cortar em linha reta entre as paradas.
  function trechoDoPercurso(percurso, de, para){
    const pts = percurso.map(p => ({ lat:p[0], lng:p[1] }));
    const perto = (alvo, ini) => { let m=ini, d=Infinity;
      for(let i=ini;i<pts.length;i++){ const x=haversineKm(pts[i],alvo); if(x<d){ d=x; m=i; } } return m; };
    const i = perto(de,0), j = perto(para,i);
    return [de, ...pts.slice(i+1,j), para];
  }
  function aoLongo(pts, fracao){
    const trechos = pts.slice(1).map((p,i) => haversineKm(pts[i],p));
    const km = trechos.reduce((s,d)=>s+d,0);
    let resta = km*fracao;
    for(let i=0;i<trechos.length;i++){
      if(resta <= trechos[i] || i===trechos.length-1){
        const f = trechos[i] ? Math.min(1, resta/trechos[i]) : 0;
        return { lat:lerp(pts[i].lat,pts[i+1].lat,f), lng:lerp(pts[i].lng,pts[i+1].lng,f), km };
      }
      resta -= trechos[i];
    }
  }

  function posicao(dateStr, filaRow, rotaParadasCoords, agoraMs, percurso){
    const ps = filaRow.paradas;
    let desvioMs = 0, pisoAnterior = -Infinity;
    const tempos = ps.map(p => {
      let t;
      if(p.real){
        const realMs = horaEpoch(dateStr, p.real);
        desvioMs = realMs - horaEpoch(dateStr, p.previsto);
        t = realMs;
      } else {
        t = horaEpoch(dateStr, p.previsto) + desvioMs;
      }
      t = Math.max(t, pisoAnterior);
      pisoAnterior = t;
      return t;
    });

    let idx = -1;
    for(let i=0;i<tempos.length;i++){ if(agoraMs >= tempos[i]) idx = i; else break; }

    if(idx === tempos.length-1){
      const last = rotaParadasCoords[rotaParadasCoords.length-1];
      return { lat:last.lat, lng:last.lng, status:"finalizado", pertoDePonto:false,
        emMovimento:false, atrasoMin:0, velocidadeKmh:0, paradaAtualId:last.id, fracao:1,
        inicioEm:tempos[0], chegadaEm:tempos[tempos.length-1] };
    }

    if(idx === -1){
      const origem = rotaParadasCoords[0];
      return { lat:origem.lat, lng:origem.lng, status:"aguardando",
        pertoDePonto:true, emMovimento:false, atrasoMin:0, velocidadeKmh:0,
        paradaAtualId:origem.id, fracao:0 };
    }

    const de = rotaParadasCoords[idx];
    const para = rotaParadasCoords[idx+1];
    const tDe = tempos[idx], tPara = tempos[idx+1];
    const duracaoMs = Math.max(1, tPara - tDe);
    const raw = (agoraMs - tDe) / duracaoMs;
    const fracao = Math.min(1, Math.max(0, raw));

    // Atraso projetado para a PRÓXIMA parada: quando um check-in real
    // anterior empurrou o horário efetivo de chegada em "para" (tPara) para
    // depois do previsto original daquela parada, isso é o atraso que a
    // fiscalização digital deve detectar — mesmo com o veículo ainda a
    // caminho, antes de realmente chegar lá. Sem nenhum atraso real
    // registrado, tPara === previsto original e atrasoMin fica em 0.
    const previstoOriginalPara = horaEpoch(dateStr, ps[idx+1].previsto);
    const atrasoMin = Math.max(0, (tPara - previstoOriginalPara) / 60000);

    // leve ruído determinístico (não aleatório de verdade) só pra a linha
    // não parecer um traçado perfeitamente reto — mesma fração = mesmo ruído
    // em qualquer aba, então continua consistente entre painéis.
    const seed = Math.sin(filaRow.veiculoId.length*999 + Math.round(fracao*1000)) * 0.0006;

    const via = percurso && percurso.length > 1 ? aoLongo(trechoDoPercurso(percurso, de, para), fracao) : null;
    const distKm = via ? via.km : haversineKm(de, para);
    const velocidadeKmh = duracaoMs>0 ? Math.round((distKm/(duracaoMs/3600000))*10)/10 : 0;

    return {
      lat: via ? via.lat : lerp(de.lat, para.lat, fracao) + seed,
      lng: via ? via.lng : lerp(de.lng, para.lng, fracao) + seed,
      status: "em-viagem", pertoDePonto: fracao > 0.85 || fracao < 0.12,
      emMovimento: fracao > 0 && fracao < 1, atrasoMin, velocidadeKmh,
      paradaAtualId: para.id, fracao, inicioEm: tempos[0], chegadaEm: tempos[tempos.length-1],
    };
  }

  const proximaGravacao = {};   // veiculoId -> timestamp da próxima amostra a persistir
  const cacheVisual = {};       // veiculoId -> última posição calculada (p/ leitura síncrona)

  // CMD001-B: numa demo longa, telemetria_<data> cresce indefinidamente no
  // localStorage (1 linha por veículo a cada 5-45s). Aparamos para as N
  // amostras mais recentes sempre que passa do teto.
  const TETO_TELEMETRIA = 1500;
  async function aparar(col){
    const arr = await DB.all(col);
    if(arr.length <= TETO_TELEMETRIA) return;
    arr.sort((a,b)=>a.ts-b.ts);
    await DB.setAll(col, arr.slice(-TETO_TELEMETRIA));
  }

  async function tick(dateStr){
    const [fila, rota, veiculos, pessoas, sessoes] = await Promise.all([
      FILA.get(dateStr).then(f => f.length ? f : FILA.build(dateStr, ROTA_PADRAO)),
      DB.get("rotas", COOP.ROTA_PADRAO),
      DB.all("veiculos"),
      DB.all("pessoas"),
      DB.all("sessoesCondutor"),
    ]);
    if(!rota) return {};
    const coords = (rota.paradas||[]).slice().sort((a,b)=>a.ordem-b.ordem);
    const percurso = window.Mapa?.percurso && coords.length > 1 ? window.Mapa.percurso(coords, rota.tracado) : null;
    const percursoVolta = percurso ? percurso.slice().reverse() : null;
    const agora = Date.now();
    const nomes=new Map(pessoas.map(p=>[p.id,p.nome]));
    const condutores=new Map(sessoes.filter(s=>!s.encerradoEm).map(s=>[s.veiculoId,s.motoristaId]));
    const elegiveis=new Set(fila.map(r=>r.veiculoId));
    for(const id of Object.keys(cacheVisual))if(!elegiveis.has(id))delete cacheVisual[id];

    for(const row of fila){
      const v = veiculos.find(x => x.id === row.veiculoId);
      if(!v || v.situacao !== "Ativo"){delete cacheVisual[row.veiculoId];continue;}

      const coordenadas = row.sentido==="volta" ? [...coords].reverse() : coords;
      const pos = posicao(dateStr, row, coordenadas, agora, row.sentido==="volta" ? percursoVolta : percurso);
      cacheVisual[row.veiculoId] = { ...pos, veiculoId: row.veiculoId, prefixo: v.prefixo, atualizadaEm: agora,
        origem:"simulacao",motorista:nomes.get(condutores.get(v.id)||v.motoristaId),placa:v.placa,
        sentido:row.sentido==="volta"?"Volta":"Ida",
        status:v.demoSemSinal&&pos.atrasoMin>0?"sem-sinal":row.liberacao&&!row.paradas[0].real&&pos.status==="aguardando"?"liberada":pos.status };

      const proxima = proximaGravacao[row.veiculoId] || 0;
      if(agora < proxima) continue;

      const sessao = { perfil:"motorista", cooperativaId:"coop", motoristaId: v.motoristaId };
      const viagem = {
        ativa: pos.status !== "finalizado", cooperativaId:"coop", motoristaId: v.motoristaId,
        inicioAutorizado: horaEpoch(dateStr, row.paradas[0].previsto) - 15*60000,
        fimAutorizado: horaEpoch(dateStr, row.paradas[row.paradas.length-1].previsto) + 60*60000,
      };
      if(!v.motoristaId || !Telemetria.autorizarColeta({ sessao, viagem, agora })) continue;

      const amostra = {
        id: DB.uid(), veiculoId: v.id, cooperativaId: "coop", data: dateStr,
        lat: pos.lat, lng: pos.lng, velocidadeKmh: pos.velocidadeKmh,
        paradaAtualId: pos.paradaAtualId, atrasoMin: Math.round(pos.atrasoMin*10)/10,
        origem: "simulacao", capturadaEm: agora, recebidaEm: agora, ts: agora,
      };
      await DB.put("telemetria_" + dateStr, amostra);
      await DB.put("telemetria_live", { ...amostra, id: v.id }); // 1 linha por veículo, leitura rápida
      await aparar("telemetria_" + dateStr);

      if(pos.atrasoMin > 0){
        // CMD002 seção 04: trecho A→B é penalizável; B→C é só fiscalizado.
        // Descobrimos o trecho pelo índice da parada seguinte em relação ao
        // ponto B configurado (COOP.PONTO_B_INDEX).
        const idxProxima = coordenadas.findIndex(p => p.id === pos.paradaAtualId);
        const trecho = idxProxima >= 0 && idxProxima <= FILA.indiceFiscal(row) ? "A-B" : "B-C";

        // CMD002 seção 04: falha de sinal/GPS deve gerar revisão, não
        // penalidade automática direta. Nesta demonstração (sempre simulada,
        // nunca GPS real) isso é simulado deterministicamente em alguns
        // veículos marcados com demoSemSinal — nunca confundir com GPS real.
        const sinal = v.demoSemSinal ? "sem-sinal" : "atualizada";

        await Penalidades.aplicarSeNecessario({
          dateStr, veiculoId: v.id, paradaId: pos.paradaAtualId, atrasoMin: pos.atrasoMin, trecho, sinal,
          motivo: `Atraso de ${Math.round(pos.atrasoMin)}min detectado via telemetria (simulada) na parada ${pos.paradaAtualId}`,
          origem: "telemetria-automatica",
        });
      }

      proximaGravacao[row.veiculoId] = agora + Telemetria.intervaloEnvioMs(pos);
    }
    return cacheVisual;
  }

  // Garante que a demonstração sempre mostre veículos em movimento, não
  // importa a hora em que for aberta: se a janela autorizada da escala real
  // de hoje (C.PRIMEIRA_SAIDA fixo) já passou inteira, reconstrói a fila do
  // dia ancorada em "agora - 2min" só para fins de demonstração. Se a janela
  // real ainda está ativa (ex.: testando de manhã, perto do horário real),
  // a escala real não é tocada.
  //
  // CMD005-E — defeito real corrigido: desde o CMD003, FILA.build() é
  // idempotente e PRESERVA o previsto já gravado, então a chamada antiga
  // FILA.build(..., T.now()-2) não reancorava mais nada. Resultado observado
  // na homologação de 16/12: depois de ~11h toda a frota aparecia como
  // "Viagem concluída" com "Real —" e nenhum veículo em movimento.
  // Agora a reancoragem desloca só os horários PREVISTOS das viagens,
  // preservando ordem da fila, liberações, penalidades e sentido; e só
  // acontece se o dia não tiver NENHUM registro real (check-in do fiscal,
  // saída liberada pela Operação ou 2ª viagem) — dado real nunca é tocado.
  // O relógio continua sempre o real (Date.now()); o que é "simulado" é a
  // escala de demonstração, cuja base fica registrada para as telas
  // mostrarem a diferença (ver Simulador.ancoraDemo).
  const chaveAncora = dateStr => "coop_candeias_ancora_" + dateStr;
  function ancoraDemo(dateStr){
    try{ return JSON.parse(localStorage.getItem(chaveAncora(dateStr))) || null; }catch(e){ return null; }
  }
  function temRegistroReal(fila){
    return fila.some(f => (f.viagemNum||1) > 1 || f.paradas.some(p => p.real || (p.registros && p.registros.length)));
  }
  // CMD005-G: `emRota` (usado ao iniciar a demonstração) recua a base para que
  // já existam veículos distribuídos pelo percurso. Com a base em "agora - 2
  // min", toda a frota começava a menos de 400 m do terminal e o mapa mostrava
  // um único grupo de 30, mesmo com veículos já em viagem.
  async function ancorarDemoSeNecessario(dateStr, agora = Date.now(), { emRota = false } = {}){
    // CMD005-F: no acesso real sincronizado a escala é a da cooperativa —
    // nunca é deslocada pela demonstração.
    if(window.COOP?.SYNC_REAL) return { ancorada:false, motivo:"acesso-real" };
    let fila = await FILA.get(dateStr);
    if(!fila.length) fila = await FILA.build(dateStr, COOP.ROTA_PADRAO);
    if(!fila.length) return { ancorada:false, motivo:"sem-fila" };
    const aindaValida = fila.some(f => {
      const inicio = horaEpoch(dateStr, f.paradas[0].previsto) - 15*60000;
      const fim = horaEpoch(dateStr, f.paradas[f.paradas.length-1].previsto) + 60*60000;
      return agora >= inicio && agora < fim;
    });
    if(aindaValida) return { ancorada:false, motivo:"escala-valida" };
    if(temRegistroReal(fila)) return { ancorada:false, motivo:"registros-reais" };
    const ordenadas = fila.slice().sort((a,b) => (a.filaPosicao||0) - (b.filaPosicao||0));
    const mins = ordenadas.map(f => T.toMin(f.paradas[0].previsto));
    const original = mins.length > 1 && mins[1] > mins[0] ? mins[1] - mins[0] : COOP.INTERVALO_MIN;
    const agoraMin = new Date(agora).getHours()*60 + new Date(agora).getMinutes();
    // Os horários são "HH:MM" do próprio dia: uma escala que passasse da
    // meia-noite voltaria a 00:xx e esses veículos apareceriam já
    // "concluídos". Comprime o intervalo da DEMONSTRAÇÃO para caber até
    // 23:59 (mínimo de 1 min); só depois das ~23h ainda pode não caber.
    const duracao = T.toMin(ordenadas[0].paradas[ordenadas[0].paradas.length-1].previsto) - T.toMin(ordenadas[0].paradas[0].previsto);
    const base = emRota ? Math.max(0, agoraMin - Math.max(2, Math.round(duracao*.9))) : agoraMin - 2;
    const cabe = ordenadas.length > 1 ? Math.floor((1439 - base - Math.max(0,duracao)) / (ordenadas.length-1)) : original;
    const intervalo = Math.max(1, Math.min(original, cabe));
    ordenadas.forEach((f,i) => {
      const desloc = base + i*intervalo - T.toMin(f.paradas[0].previsto);
      f.paradas.forEach(p => { p.previsto = T.toHHMM(T.toMin(p.previsto) + desloc); });
    });
    await DB.setAll(FILA.colFila(dateStr), ordenadas);
    const info = { base:T.toHHMM(base), intervalo, em:agora };
    try{ localStorage.setItem(chaveAncora(dateStr), JSON.stringify(info)); }catch(e){ /* sem localStorage: só não exibe a base */ }
    return { ancorada:true, ...info };
  }

  let handle = null;
  function start(dateStr, onUpdate){
    stop();
    // CMD005-F: com dados reais as posições vêm só do GPS real (gps-real.js);
    // a simulação não roda e não grava nada. As telas seguem atualizando
    // pelo próprio intervalo e pela sincronização.
    // (sem chamar onUpdate: uma lista vazia apagaria do mapa as posições GPS.)
    if(window.COOP?.SYNC_REAL) return { stop };
    const loop = async () => { const c = await tick(dateStr); if(onUpdate) onUpdate(c); };
    ancorarDemoSeNecessario(dateStr, Date.now(), { emRota:true }).then(loop);
    handle = setInterval(loop, 4000);
    return { stop };
  }
  function stop(){ if(handle){ clearInterval(handle); handle = null; } }

  function limparAncora(dateStr){ try{ localStorage.removeItem(chaveAncora(dateStr)); }catch(e){ /* sem localStorage */ } }

  window.Simulador = { posicao, horaEpoch, haversineKm, tick, start, stop, cacheVisual,
    ancorarDemoSeNecessario, ancoraDemo, limparAncora, temRegistroReal };
})();
