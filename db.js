/* ============================================================
   DB — camada de dados
   Async por padrão: hoje grava em localStorage; ao ativar
   USE_FIRESTORE, os mesmos métodos passam a usar o Firestore
   (mesma assinatura, nada muda nas telas).
   ============================================================ */
(function(){
  const C = window.COOP;
  // CMD005-F: COL_DADOS (só no acesso real sincronizado) separa a réplica
  // da cooperativa real da demonstração; sem ele, nada muda.
  const key = col => (C.COL_DADOS || C.COL) + col;
  const useFS = () => C.USE_FIRESTORE && window.firebase && firebase.apps.length;

  function fs(){ return firebase.firestore(); }

  const local = {
    all(col){ try{ return JSON.parse(localStorage.getItem(key(col))||"[]"); }catch(e){ return []; } },
    save(col,arr){ localStorage.setItem(key(col), JSON.stringify(arr)); },
  };

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);

  window.DB = {
    uid,
    async all(col){
      if(useFS()){
        const s = await fs().collection(key(col)).get();
        return s.docs.map(d => ({id:d.id, ...d.data()}));
      }
      return local.all(col);
    },
    async get(col,id){
      const list = await this.all(col);
      return list.find(x => x.id === id) || null;
    },
    async put(col,obj){
      obj = {...obj};
      if(!obj.id) obj.id = uid();
      if(useFS()){ await fs().collection(key(col)).doc(obj.id).set(obj,{merge:true}); return obj; }
      const list = local.all(col);
      const i = list.findIndex(x => x.id === obj.id);
      if(i>=0) list[i] = obj; else list.push(obj);
      local.save(col,list); return obj;
    },
    async del(col,id){
      if(useFS()){ await fs().collection(key(col)).doc(id).delete(); return; }
      local.save(col, local.all(col).filter(x => x.id !== id));
    },
    async setAll(col,arr){
      if(useFS()){
        const batch = fs().batch();
        arr.forEach(o => batch.set(fs().collection(key(col)).doc(o.id), o));
        await batch.commit();
        return;
      }
      local.save(col,arr);
    }
  };

  window.T = {
    toMin(hhmm){ const [h,m]=String(hhmm||"00:00").split(":").map(Number); return h*60+m; },
    toHHMM(min){ min=((min%1440)+1440)%1440; return String(Math.floor(min/60)).padStart(2,"0")+":"+String(min%60).padStart(2,"0"); },
    now(){ const d=new Date(); return d.getHours()*60+d.getMinutes(); },
    today(){ const d=new Date(); return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,"0")).join("-"); },
    weekday(dateStr){ return new Date(dateStr+"T12:00:00").getDay(); },
  };

  window.Caixa = {
    async exigirExercicioAberto(data){
      if(await DB.get("fechamentosCaixa",String(data).slice(0,4)))
        throw new Error("Exercício encerrado. Registre correções no exercício corrente.");
    },
    async fecharExercicio(ano, responsavelId, hoje=T.today()){
      if(!/^\d{4}$/.test(ano) || ano>=hoje.slice(0,4) || !responsavelId)
        throw new Error("Selecione um exercício anterior e um responsável.");
      const fechar = async ()=>{
        const existente = await DB.get("fechamentosCaixa",ano);
        if(existente) return existente;
        const saldo = this.resumo(await DB.all("financeiro"),ano+"-01-01",ano+"-12-31",hoje);
        const registro = await DB.put("fechamentosCaixa",{id:ano,...saldo,responsavelId,fechadoEm:new Date().toISOString()});
        await window.logAuditAction?.("Exercício financeiro encerrado",ano);
        return registro;
      };
      return window.navigator?.locks ? navigator.locks.request(key("caixa"),fechar) : fechar();
    },
    quitada(c){ return ["quitado","paga","pago"].includes(String(c.situacao).trim().toLowerCase()); },
    resumo(lancamentos, inicio="", fim=T.today(), hoje=T.today()){
      const centavos = f => Math.round(Number(f.valor||0)*100);
      const limite = fim < hoje ? fim : hoje;
      const efetivos = lancamentos.filter(f=>!f.status || f.status==="Liquidado")
        .map(f=>({...f,liquidacao:f.pagamento || f.data}))
        .filter(f=>f.liquidacao && f.liquidacao<=limite);
      const saldoInicial = efetivos.filter(f=>f.liquidacao<inicio).reduce((s,f)=>s+centavos(f),0);
      const periodo = efetivos.filter(f=>f.liquidacao>=inicio);
      const entradas = periodo.filter(f=>f.valor>0).reduce((s,f)=>s+centavos(f),0);
      const saidas = periodo.filter(f=>f.valor<0).reduce((s,f)=>s-centavos(f),0);
      const pendentes = lancamentos.filter(f=>f.status==="Pendente" && f.data>=inicio && f.data<=fim)
        .reduce((s,f)=>s+Math.abs(centavos(f)),0);
      return {saldoInicial:saldoInicial/100,entradas:entradas/100,saidas:saidas/100,
        pendentes:pendentes/100,saldo:(saldoInicial+entradas-saidas)/100};
    },
    async pagamento(id, {reabrir=false, motivo="", responsavelId="", nome=""}={}){
      if(C.USE_FIRESTORE) throw new Error("A baixa exige uma transação no servidor.");
      const registrar = async () => {
        const c = await DB.get("cobrancas",id);
        if(!c) throw new Error("Cobrança não encontrada.");
        if(this.quitada(c) !== reabrir) return false;
        const agora = Date.now(), hoje = T.today();
        await this.exigirExercicioAberto(hoje);
        const numero = c.cicloPagamento || 1;
        const finId = "baixa_"+id+"_"+numero;
        if(reabrir){
          if(!motivo.trim()) throw new Error("Informe a justificativa do estorno.");
          const original = c.finId && await DB.get("financeiro",c.finId);
          if(original && !original.estornadoEm){
            await DB.put("financeiro",{id:"estorno_"+original.id,estornoDeId:original.id,
              valor:-Number(original.valor),tipo:original.tipo,descricao:"Estorno: "+original.descricao,
              data:hoje,pagamento:hoje,status:"Liquidado",motivo,responsavelId,ts:agora});
            await DB.put("financeiro",{...original,estornadoEm:agora});
          }
          Object.assign(c,{situacao:"Aberto",pagoEm:"",finId:"",cicloPagamento:numero+1});
        }else{
          await DB.put("financeiro",{id:finId,tipo:c.tipo==="Mensalidade"?"Mensalidade":"Taxa",
            valor:Math.abs(c.valor),descricao:`${c.tipo} ${nome} (${c.referencia})`,
            data:hoje,pagamento:hoje,status:"Liquidado",cobrancaId:id,responsavelId,ts:agora});
          Object.assign(c,{situacao:"Quitado",pagoEm:hoje,finId,cicloPagamento:numero});
        }
        c.historico = [...(c.historico || []),{acao:reabrir?"estorno":"pagamento",motivo,responsavelId,ts:agora}];
        await DB.put("cobrancas",c);
        await window.logAuditAction?.(reabrir?"Cobrança reaberta":"Pagamento de cobrança",id+" "+motivo);
        return true;
      };
      return window.navigator?.locks ? navigator.locks.request(key("cobranca_"+id), registrar) : registrar();
    },
  };

  /* -------------------- lógica da fila com paradas -------------------- */
  window.FILA = {
    colFila(dateStr){ return "fila_"+dateStr; },
    sentido(row){ return row?.sentido || "ida"; },
    indiceFiscal(row){
      const indice = Math.min(row.paradas.length-1,C.PONTO_B_INDEX ?? 2);
      return this.sentido(row)==="volta" ? row.paradas.length-1-indice : indice;
    },
    previsao(row, indice){
      const paradas = row.paradas;
      if (!paradas[0].real || !indice) return paradas[indice].previsto;
      const deslocamento = (T.toMin(paradas[indice].previsto)-T.toMin(paradas[0].previsto)+1440)%1440;
      return T.toHHMM(T.toMin(paradas[0].real)+deslocamento);
    },

    // monta a fila do dia a partir das escalas dos veículos ativos.
    //
    // CMD002 — correção global do risco documentado no CMD001-B: toda tela
    // chamava build() direto, achando que só criava a fila se ela não
    // existisse — mas build() sempre SOBRESCREVIA tudo, apagando check-ins
    // reais (.real), posição na fila já penalizada (filaPosicao) e status
    // (ex.: "finalizado") sempre que alguém reabria a aba ou clicava
    // "Carregar"/"Iniciar simulação". Agora build() é IDEMPOTENTE: se já
    // existe fila para o dia, funde o que tem por veiculoId — preserva
    // real/registros/status/filaPosicao/supervisorId de quem já estava lá, e
    // só adiciona posição nova (no fim da fila) para veículo que entrou na
    // escala depois. Viagem já "finalizado" nunca é tocada. Isso permite que
    // qualquer tela continue chamando FILA.build(...) como sempre chamou,
    // sem precisar saber se a fila já existe — centralizando a geração,
    // leitura e atualização num único ponto (CMD002, seção 03).
    //
    // baseMinOverride (opcional, CMD001-B): minuto-do-dia da 1ª saída, só pra
    // quem quiser ancorar a demonstração de telemetria no horário atual em vez
    // do horário real de operação (C.PRIMEIRA_SAIDA).
    async build(dateStr, rotaId, baseMinOverride){
      const wd = T.weekday(dateStr);
      const veic = await DB.all("veiculos");
      const rota = await DB.get("rotas", rotaId || C.ROTA_PADRAO);
      if(!rota) return [];

      const paradas = (rota.paradas || []).sort((a,b) => a.ordem - b.ordem);
      const eleg = veic
        .filter(v => v.situacao==="Ativo" && (v.escalaDias||[]).includes(wd))
        .sort((a,b)=> (a.ordemBase||0)-(b.ordemBase||0));

      const existente = await this.get(dateStr);
      const porVeiculo = Object.fromEntries(existente.map(f=>[f.veiculoId,f]));
      let proximaPosicaoLivre = existente.length
        ? Math.max(...existente.map(f=>f.filaPosicao||0)) + 1
        : 1;

      const base = baseMinOverride ?? T.toMin(C.PRIMEIRA_SAIDA);
      const fila = eleg.map((v,i)=>{
        const anterior = porVeiculo[v.id];
        const ordenadas = this.sentido(anterior)==="volta" ? [...paradas].reverse() : paradas;
        const filaParadas = ordenadas.map((p,pi) => {
          const paradaAnterior = anterior?.paradas?.find(x=>x.parada===p.id);
          return {
            parada: p.id,
            nome: p.nome,
            ordem: pi+1,
            // CMD003 seção 03 — bug encontrado ao testar "retornar à fila":
            // build() recalculava o previsto de TODA viagem a cada chamada,
            // mesmo uma já existente — então o horário da 2ª viagem (fixado
            // por retornarAFila, baseado em "agora") era imediatamente
            // substituído de volta pelo horário da 1ª viagem assim que
            // qualquer tela recarregasse a fila (toda tela chama build()).
            // Preserva o previsto já gravado; só calcula do zero pra viagem
            // que nunca existiu (veículo entrando na fila pela 1ª vez hoje).
            // Mudar o intervalo entre saídas continua sendo reindex(), uma
            // ação explícita separada — não depende de build() recalcular.
            previsto: paradaAnterior?.previsto || T.toHHMM(base + i*C.INTERVALO_MIN + pi*C.INTERVALO_PARADA_MIN),
            real: paradaAnterior?.real || "",
            registros: paradaAnterior?.registros || [] // fiscalizações dessa parada
          };
        });
        return {
          ...anterior,
          // CMD005-F: no acesso sincronizado o id é o do veículo, para dois
          // aparelhos montando a fila do mesmo dia gerarem o MESMO documento
          // (o segundo recebe conflito e adota o do primeiro, sem duplicar).
          id: anterior?.id || (C.SYNC_REAL ? v.id : DB.uid()),
          veiculoId: v.id,
          filaPosicao: anterior?.filaPosicao ?? (proximaPosicaoLivre++),
          rotaId: rota.id,
          paradas: filaParadas,
          status: anterior?.status || "aguardando",
          supervisorId: anterior?.supervisorId || "",
          ts: anterior?.ts || Date.now(),
          // CMD003 seção 03 — operação contínua: nº da viagem do dia e
          // histórico das viagens já concluídas (ver retornarAFila). build()
          // precisa preservar os dois ao refundir, senão qualquer tela que
          // chamasse build() de novo apagaria silenciosamente esse estado.
          viagemNum: anterior?.viagemNum || 1,
          historicoViagens: anterior?.historicoViagens || [],
        };
      });
      for (const anterior of existente) {
        if (!fila.some(row => row.id === anterior.id) && anterior.paradas.some(p => p.real)) fila.push(anterior);
      }
      await DB.setAll(this.colFila(dateStr), fila);
      return fila;
    },

    // CMD003 seção 03 — "ao concluir uma viagem, permitir retorno organizado
    // à fila correspondente, respeitando escala, disponibilidade, descanso e
    // penalidades": permite múltiplas viagens por veículo no mesmo dia, no
    // MESMO sentido já operado (Candeias→Madre de Deus) — isto NÃO implementa
    // operação nos dois sentidos (ida e volta como trechos distintos), que
    // continua fora do escopo desta entrega (ver relatório final).
    async retornarAFila(dateStr, veiculoId, opts = {}){
      const arr = await this.get(dateStr);
      const row = arr.find(f=>f.veiculoId===veiculoId);
      if(!row) throw new Error("Veículo não está na fila de hoje.");
      if(!row.paradas.every(p=>p.real)) throw new Error("A viagem atual ainda não foi concluída (nem todas as paradas têm chegada registrada).");

      const veic = await DB.get("veiculos", veiculoId);
      const wd = T.weekday(dateStr);
      if(!veic || veic.situacao!=="Ativo" || !(veic.escalaDias||[]).includes(wd))
        throw new Error("Veículo fora de escala/disponibilidade — não pode retornar à fila hoje.");

      const ultimaChegadaMin = T.toMin(row.paradas[row.paradas.length-1].real);
      const nowM = opts.nowMin ?? T.now();
      const descansoMin = opts.descansoMin ?? C.INTERVALO_MIN;
      if(nowM - ultimaChegadaMin < descansoMin)
        throw new Error(`Descanso mínimo entre viagens: aguarde até ${T.toHHMM(ultimaChegadaMin+descansoMin)}.`);

      const arrOrdenado = arr.sort((a,b)=>a.filaPosicao-b.filaPosicao);
      const novaPosicao = Math.max(...arrOrdenado.map(f=>f.filaPosicao||0)) + 1;

      row.historicoViagens = [...(row.historicoViagens||[]), {
        viagemNum: row.viagemNum||1, sentido:this.sentido(row), paradas: row.paradas, liberacao:row.liberacao, finalizadoEm: Date.now()
      }];
      delete row.liberacao;
      row.viagemNum = (row.viagemNum||1) + 1;
      row.sentido = this.sentido(row)==="ida" ? "volta" : "ida";
      row.paradas = [...row.paradas].reverse().map((p,pi)=>({ ...p, ordem:pi+1, previsto: T.toHHMM(nowM + pi*C.INTERVALO_PARADA_MIN), real:"", registros:[] }));
      row.status = "aguardando";
      row.filaPosicao = novaPosicao;

      await this.saveRow(dateStr, row);
      await window.logAuditAction?.("Retorno organizado à fila", `veiculoId=${veiculoId} viagemNum=${row.viagemNum} posicao=${novaPosicao}`);
      return row;
    },

    // reconstrução EXPLÍCITA e destrutiva — apaga toda a fila do dia e
    // monta do zero, ignorando o que existia (inclusive check-ins reais).
    // Diferente de build(), que agora é seguro, isto é uma ação deliberada:
    // só deve ser chamada a partir de um botão explícito ("Reconstruir fila
    // do zero"), nunca automaticamente, e deve avisar o usuário antes.
    async reconstruirDoZero(dateStr, rotaId, baseMinOverride){
      await DB.setAll(this.colFila(dateStr), []);
      return this.build(dateStr, rotaId, baseMinOverride);
    },

    async get(dateStr){ return DB.all(this.colFila(dateStr)); },

    async saveRow(dateStr, row){ 
      let arr = await this.get(dateStr);
      const i = arr.findIndex(x => x.id === row.id);
      if(i >= 0) arr[i] = row;
      else arr.push(row);
      await DB.setAll(this.colFila(dateStr), arr);
      return row;
    },

    // reordena e recalcula ordem + horário previsto de TODAS as paradas
    async reindex(dateStr, arr, intervaloMin){
      // CMD005-E: mantém o INÍCIO atual da escala do dia (a 1ª saída prevista
      // mais cedo). Antes voltava sempre a PRIMEIRA_SAIDA (05:00): numa escala
      // de demonstração reancorada, uma penalidade ou a troca de cenário
      // jogava a frota inteira para o passado e tudo aparecia "concluído".
      const inicios = arr.map(f => f.paradas?.[0]?.previsto).filter(Boolean).map(T.toMin);
      const base = inicios.length ? Math.min(...inicios) : T.toMin(C.PRIMEIRA_SAIDA);
      arr.forEach((f,i)=>{
        f.filaPosicao = i+1;
        f.paradas.forEach((p,pi) => {
          p.previsto = T.toHHMM(base + i*(intervaloMin||C.INTERVALO_MIN) + pi*C.INTERVALO_PARADA_MIN);
        });
      });
      await DB.setAll(this.colFila(dateStr), arr);
      return arr;
    },

    // penalidade: desce o veículo N posições e reorganiza a fila
    async aplicarPenalidade(dateStr, veiculoId, posicoes){
      let arr = (await this.get(dateStr)).sort((a,b)=>a.filaPosicao-b.filaPosicao);
      const from = arr.findIndex(f=>f.veiculoId===veiculoId);
      if(from<0) return arr;
      const to = Math.min(arr.length-1, from+Number(posicoes));
      const [item] = arr.splice(from,1);
      arr.splice(to,0,item);
      return this.reindex(dateStr, arr);
    },
  };

  /* --------- CMD003 retificação — autorização de motoristas por veículo ---------
     Hierarquia exigida: quem cadastra/autoriza/bloqueia motorista de um veículo é
     o PROPRIETÁRIO desse veículo (ou o responsavelId que ele designar) — nunca a
     Operação, que só pode VISUALIZAR quem está conduzindo. Isto é reforçado aqui
     (camada de dados), não só escondendo botões na tela: qualquer tela que chamar
     Condutores.autorizar/bloquear precisa passar quem está pedindo (solicitanteId)
     e a função recusa se essa pessoa não for dona nem responsável do veículo —
     mas como todo este projeto roda só no navegador (sem backend real), isto é
     uma simulação da regra, não uma garantia de segurança de produção (mesma
     ressalva já documentada para os demais perfis/telas deste sistema). */
  window.Condutores = {
    async podeGerenciar(veiculoId, pessoaId){
      const v = await DB.get("veiculos", veiculoId);
      if(!v || !pessoaId) return false;
      return v.proprietarioId===pessoaId || (!!v.responsavelId && v.responsavelId===pessoaId);
    },

    async listarPorVeiculo(veiculoId){
      return (await DB.all("autorizacoesMotorista")).filter(a=>a.veiculoId===veiculoId);
    },

    async listarPorMotorista(motoristaId){
      return (await DB.all("autorizacoesMotorista")).filter(a=>a.motoristaId===motoristaId && a.status==="ativo");
    },

    async podeConduzir(veiculoId, motoristaId){
      const auts = await DB.all("autorizacoesMotorista");
      return auts.some(a=>a.veiculoId===veiculoId && a.motoristaId===motoristaId && a.status==="ativo");
    },

    // autoriza um motorista a conduzir um veículo. solicitanteId é quem está
    // pedindo (deve ser o proprietário ou o responsável designado do veículo).
    async autorizar(veiculoId, motoristaId, solicitanteId){
      if(!(await this.podeGerenciar(veiculoId, solicitanteId)))
        throw new Error("Só o proprietário (ou responsável designado) do veículo pode autorizar motoristas.");
      const auts = await DB.all("autorizacoesMotorista");
      const existente = auts.find(a=>a.veiculoId===veiculoId && a.motoristaId===motoristaId);
      if(existente){
        existente.status = "ativo";
        await DB.put("autorizacoesMotorista", existente);
        return existente;
      }
      const nova = { id:DB.uid(), veiculoId, motoristaId, autorizadoPorId:solicitanteId, status:"ativo", criadoEm:Date.now() };
      await DB.put("autorizacoesMotorista", nova);
      return nova;
    },

    async bloquear(autorizacaoId, solicitanteId){
      const a = await DB.get("autorizacoesMotorista", autorizacaoId);
      if(!a) return null;
      if(!(await this.podeGerenciar(a.veiculoId, solicitanteId)))
        throw new Error("Só o proprietário (ou responsável designado) do veículo pode bloquear motoristas.");
      a.status = "bloqueado";
      await DB.put("autorizacoesMotorista", a);
      // se o motorista bloqueado estiver conduzindo agora, encerra a sessão
      const sessao = await window.Sessoes.ativaPara(a.veiculoId);
      if(sessao && sessao.motoristaId===a.motoristaId) await window.Sessoes.encerrar(a.veiculoId, solicitanteId, "Motorista bloqueado pelo proprietário");
      return a;
    },

    async definirResponsavel(veiculoId, responsavelId, solicitanteId){
      const v = await DB.get("veiculos", veiculoId);
      if(!v) return null;
      if(v.proprietarioId!==solicitanteId)
        throw new Error("Só o proprietário titular do veículo pode designar um responsável.");
      v.responsavelId = responsavelId || "";
      await DB.put("veiculos", v);
      return v;
    },
  };

  /* Escala de condutores: preserva a escala operacional de cada veículo. */
  window.Turnos = {
    async listar(veiculoId){
      return (await DB.all("turnosCondutor")).filter(t=>t.veiculoId===veiculoId)
        .sort((a,b)=>a.inicio.localeCompare(b.inicio));
    },
    async agendar({veiculoId, motoristaId, inicio, fim}, gestorId){
      if(!(await Condutores.podeGerenciar(veiculoId,gestorId)))
        throw new Error("Apenas o proprietário ou responsável pode agendar turnos.");
      if(!(await Condutores.podeConduzir(veiculoId,motoristaId)))
        throw new Error("Selecione um motorista autorizado para o veículo.");
      const formato = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/;
      if(!formato.test(inicio) || !formato.test(fim) || inicio>=fim ||
        !Number.isFinite(Date.parse(inicio)) || !Number.isFinite(Date.parse(fim)))
        throw new Error("Informe início e fim válidos, em ordem.");
      // A demonstração usa uma única gravação síncrona neste navegador.
      if(C.USE_FIRESTORE) throw new Error("Turnos indisponíveis sem backend transacional.");
      const turnos = local.all("turnosCondutor");
      if(turnos.some(t=>(t.veiculoId===veiculoId || t.motoristaId===motoristaId) &&
        inicio<t.fim && fim>t.inicio))
        throw new Error("O veículo ou motorista já tem turno nesse horário.");
      return DB.put("turnosCondutor",{veiculoId,motoristaId,inicio,fim,criadoPor:gestorId});
    },
    async remover(veiculoId,id,gestorId){
      if(!(await Condutores.podeGerenciar(veiculoId,gestorId)))
        throw new Error("Apenas o proprietário ou responsável pode remover turnos.");
      const turno = await DB.get("turnosCondutor",id);
      if(turno?.veiculoId!==veiculoId) throw new Error("Turno não encontrado neste veículo.");
      if(C.USE_FIRESTORE) throw new Error("Turnos indisponíveis sem backend transacional.");
      await DB.del("turnosCondutor",id);
    }
  };

  /* --------- CMD003 retificação — sessão de condução (equivalente à sessão
     GPS do app Android, simulada aqui: este projeto é um app web, não existe
     app Android nem GPS real neste repositório). Garante, nesta simulação:
     1 sessão aberta por veículo, 1 sessão aberta por motorista. */
  window.Sessoes = {
    async trocarVeiculo(origemId, destinoId, motoristaId){
      if (C.USE_FIRESTORE) throw new Error("A troca exige uma transação no servidor.");
      const trocar = async () => {
        if (!(await Condutores.podeConduzir(destinoId,motoristaId)))
          throw new Error("Motorista sem autorização para o veículo selecionado.");
        const destino = await DB.get("veiculos",destinoId);
        if (destino?.situacao !== "Ativo") throw new Error("Veículo indisponível.");
        const sessoes = local.all("sessoesCondutor");
        const atual = sessoes.find(s=>s.motoristaId===motoristaId && !s.encerradoEm);
        if (atual?.veiculoId===destinoId) return atual;
        if (!atual || atual.veiculoId!==origemId) throw new Error("O turno mudou. Atualize a tela.");
        if (sessoes.some(s=>s.veiculoId===destinoId && !s.encerradoEm))
          throw new Error("O destino já está em condução.");
        const agora = Date.now();
        atual.encerradoEm = agora;
        atual.motivoEncerramento = "Troca de veículo";
        const nova = {id:DB.uid(),veiculoId:destinoId,motoristaId,iniciadoEm:agora,encerradoEm:null};
        sessoes.push(nova);
        local.save("sessoesCondutor",sessoes);
        await window.logAuditAction?.("Troca de veículo", `motorista=${motoristaId} origem=${origemId} destino=${destinoId}`);
        return nova;
      };
      return window.navigator?.locks ? navigator.locks.request(key("sessoesCondutor"), trocar) : trocar();
    },
    async ativaPara(veiculoId){
      const ses = await DB.all("sessoesCondutor");
      return ses.find(s=>s.veiculoId===veiculoId && !s.encerradoEm) || null;
    },

    async ativaDoMotorista(motoristaId){
      const ses = await DB.all("sessoesCondutor");
      return ses.find(s=>s.motoristaId===motoristaId && !s.encerradoEm) || null;
    },

    // motorista efetivamente ao volante agora (sessão ativa) — cai para o
    // motoristaId titular do veículo se ninguém "assumiu" ainda (mantém as
    // telas existentes funcionando antes de qualquer sessão ser aberta).
    async motoristaAtualId(veiculoId){
      const ativa = await this.ativaPara(veiculoId);
      if(ativa) return ativa.motoristaId;
      const v = await DB.get("veiculos", veiculoId);
      return v?.motoristaId || "";
    },

    async assumir(veiculoId, motoristaId){
      if(!(await window.Condutores.podeConduzir(veiculoId, motoristaId)))
        throw new Error("Este motorista não está autorizado pelo proprietário a conduzir este veículo.");
      const jaAtiva = await this.ativaPara(veiculoId);
      if(jaAtiva && jaAtiva.motoristaId===motoristaId) return jaAtiva; // idempotente
      if(jaAtiva) throw new Error("Veículo já está em condução por outro motorista — use \"Trocar veículo\" para transferir.");
      const outraSessao = await this.ativaDoMotorista(motoristaId);
      if(outraSessao) throw new Error("Este motorista já está conduzindo outro veículo — encerre o turno antes.");
      const nova = { id:DB.uid(), veiculoId, motoristaId, iniciadoEm:Date.now(), encerradoEm:null };
      await DB.put("sessoesCondutor", nova);
      await window.logAuditAction?.("Assumiu veículo", `motoristaId=${motoristaId} veiculoId=${veiculoId}`);
      return nova;
    },

    // transfere a condução para outro motorista autorizado, encerrando a
    // sessão atual (se houver) e abrindo a nova — "transferência automática
    // da sessão GPS" pedida na retificação, nesta simulação sem GPS real.
    async trocar(veiculoId, motoristaId){
      if(!(await window.Condutores.podeConduzir(veiculoId, motoristaId)))
        throw new Error("Este motorista não está autorizado pelo proprietário a conduzir este veículo.");
      const outraSessao = await this.ativaDoMotorista(motoristaId);
      if(outraSessao && outraSessao.veiculoId!==veiculoId)
        throw new Error("Este motorista já está conduzindo outro veículo — encerre o turno antes.");
      const atual = await this.ativaPara(veiculoId);
      if(atual){
        if(atual.motoristaId===motoristaId) return atual;
        atual.encerradoEm = Date.now();
        await DB.put("sessoesCondutor", atual);
      }
      const nova = { id:DB.uid(), veiculoId, motoristaId, iniciadoEm:Date.now(), encerradoEm:null };
      await DB.put("sessoesCondutor", nova);
      await window.logAuditAction?.("Troca de motorista", `veiculoId=${veiculoId} novoId=${motoristaId} anteriorId=${atual?.motoristaId||""}`);
      return nova;
    },

    async encerrar(veiculoId, motoristaId, motivo){
      const atual = await this.ativaPara(veiculoId);
      if(!atual) return null;
      atual.encerradoEm = Date.now();
      await DB.put("sessoesCondutor", atual);
      await window.logAuditAction?.("Encerrou turno"+(motivo?` (${motivo})`:""), `motoristaId=${motoristaId||atual.motoristaId} veiculoId=${veiculoId}`);
      return atual;
    },
  };

  /* -------------------- seed (dados de teste) -------------------- */
  // CMD003 seção 01 — correção da base antiga presa no navegador: antes, o
  // flag "seeded" nunca expirava, então quem tinha visitado a demo antes do
  // CMD002 (3 veículos/2 motoristas/2 proprietários) continuava vendo esse
  // cenário truncado para sempre, mesmo com a publicação já atualizada para
  // 30 veículos. SEED_VERSION marca a "forma" atual dos dados demonstrativos;
  // sempre que ela mudar de verdade (não só um ajuste de texto), incrementar
  // este número força a regeneração. Isto SÓ se aplica aos dados fictícios
  // desta demonstração (nunca a um cadastro real de cooperativa em produção
  // — se este código um dia passar a servir dados reais, esta migração
  // automática precisa virar uma confirmação explícita, não silenciosa).
  // CMD003 retificação — gestão de motoristas por veículo: v3 adiciona
  // veiculo.responsavelId (delegado opcional do proprietário) e as coleções
  // autorizacoesMotorista/sessoesCondutor (ver window.Condutores/Sessoes).
  const SEED_VERSION = 3;

  window.seedIfEmpty = async function(){
    const flag = C.COL+"seeded";
    const verKey = C.COL+"seedVersion";
    const versaoAtual = Number(localStorage.getItem(verKey) || 0);
    const jaSemeado = !!localStorage.getItem(flag);

    if(jaSemeado && versaoAtual >= SEED_VERSION) return;
    if(C.USE_FIRESTORE){ localStorage.setItem(flag,"1"); localStorage.setItem(verKey,String(SEED_VERSION)); return; }

    if(jaSemeado && versaoAtual < SEED_VERSION){
      Object.keys(localStorage).filter(k => k.startsWith(C.COL)).forEach(k => localStorage.removeItem(k));
    }

    await DB.put("cooperativa",{id:"coop", nome:C.COOPERATIVA, rota:C.ROTA,
      cnpj:"", presidente:"Antônio Ferreira", caixa:0});

    const rotas = [
      {
        id: "rota_candeias_madre",
        nome: "Candeias → Madre de Deus",
        origem: "Candeias",
        destino: "Madre de Deus",
        // coordenadas aproximadas (uso demonstrativo, não georreferenciado
        // com precisão de agrimensura) do corredor real Candeias→Madre de
        // Deus, Recôncavo Baiano/BA — alimenta o mapa e a simulação de
        // telemetria (CMD001-B); não é GPS real.
        paradas: [
          { id: "p1", nome: "Candeias (Origem)",      ordem: 1, lat:-12.6705, lng:-38.5456 },
          { id: "p2", nome: "Centro Candeias",         ordem: 2, lat:-12.6660, lng:-38.5490 },
          { id: "p3", nome: "Rodoviária Candeias",     ordem: 3, lat:-12.6580, lng:-38.5680 },
          { id: "p4", nome: "Entrada Madre de Deus",   ordem: 4, lat:-12.7230, lng:-38.6150 },
          { id: "p5", nome: "Madre de Deus (Destino)", ordem: 5, lat:-12.7306, lng:-38.6269 }
        ]
      }
    ];
    await DB.setAll("rotas", rotas);

    // CMD002 — demonstração comercial integrada (seção 09): cenário fictício
    // com 30 veículos, motoristas, proprietários e fiscais, coerente em
    // todos os painéis (mesma fonte de dados — DB/localStorage). Nomes e
    // documentos são fictícios, gerados por padrão, nunca de pessoas reais.
    const NOMES = ["João","Carlos","Marcos","Fábio","Roberto","Fernando","Antônio","Paulo","Ricardo","Eduardo",
      "Luiz","André","Sérgio","Rafael","Bruno","Daniel","Gustavo","Felipe","Vinícius","Thiago",
      "Mariana","Juliana","Patrícia","Camila","Fernanda","Aline","Simone","Rosana","Débora","Cristina"];
    const SOBRENOMES = ["da Silva","Oliveira","Santos","Costa","Lima","Gomes","Pereira","Ferreira","Souza","Almeida",
      "Carvalho","Barros","Teixeira","Nascimento","Araújo","Ribeiro","Cardoso","Rocha","Dias","Correia"];
    function pessoaFicticia(i, prefixo){ return `${NOMES[i%NOMES.length]} ${SOBRENOMES[(i*7)%SOBRENOMES.length]}`; }
    function docFicticio(i){ return `${String(100+i).padStart(3,"0")}.${String(200+i*3).padStart(3,"0")}.${String(300+i*7).padStart(3,"0")}-${String(i%90).padStart(2,"0")}`; }

    const pessoas = [
      // correção CMD001-B: o botão "Admin" do login existia, mas nenhuma
      // pessoa semente tinha tipo "Administrador" — dava sempre "Nenhuma
      // pessoa neste perfil" e travava o acesso ao painel administrativo.
      { id:"adm1", tipo:"Administrador", nome:"Juliana Rocha", telefone:"71987654320", doc:"012.345.678-99", situacao:"Ativo" },
      { id:"fis1", tipo:"Fiscal", nome:"Fábio Santos", telefone:"71987654323", doc:"345.678.901-22", situacao:"Ativo" },
      { id:"fis2", tipo:"Fiscal", nome:"Marcos Costa", telefone:"71987654324", doc:"456.789.012-33", situacao:"Ativo" },
      { id:"fis3", tipo:"Fiscal", nome:"Letícia Barros", telefone:"71987654329", doc:"901.234.567-88", situacao:"Ativo" },
      { id:"sup1", tipo:"Supervisor", nome:"Antônio Pereira", telefone:"71987654327", doc:"789.012.345-66", situacao:"Ativo" },
      { id:"pres1", tipo:"Presidente", nome:"Antônio Ferreira", telefone:"71987654328", doc:"890.123.456-77", situacao:"Ativo" },
    ];
    // 30 motoristas + 10 proprietários (cada proprietário com ~3 veículos)
    for(let i=1;i<=30;i++){
      pessoas.push({ id:`mot${i}`, tipo:"Motorista", nome:pessoaFicticia(i), telefone:`7198765${String(4400+i).slice(-4)}`, doc:docFicticio(i), situacao:"Ativo" });
    }
    for(let i=1;i<=10;i++){
      pessoas.push({ id:`prop${i}`, tipo:"Proprietário", nome:pessoaFicticia(i+15), telefone:`7198765${String(4500+i).slice(-4)}`, doc:docFicticio(i+30), situacao:"Ativo" });
    }
    await DB.setAll("pessoas", pessoas);

    // 30 veículos: dias de escala variados (alguns todo dia útil, alguns
    // também aos sábados) para a demo mostrar frota parcialmente ativa.
    const veiculos = [];
    for(let i=1;i<=30;i++){
      const propIdx = ((i-1)%10)+1;
      const motIdx = i;
      const cobradorIdx = (i%30)+1; // cobrador = outro motorista cadastrado, cobrindo o turno
      const escalaDias = (i%6===0) ? [1,2,3,4,5,6] : [1,2,3,4,5];
      veiculos.push({
        id:`v${i}`, prefixo:String(i).padStart(3,"0"), placa:`BA-${String(1000+i)}`,
        modelo:"Kombi", marca:"VW", ano:2012+(i%10), capacidade:8,
        proprietarioId:`prop${propIdx}`, motoristaId:`mot${motIdx}`, cobradorId:`mot${cobradorIdx}`,
        responsavelId:"", // delegado opcional designado pelo proprietário (retificação CMD003)
        situacao: i===30 ? "Manutenção" : i===29 ? "Suspenso" : "Ativo",
        escalaDias, documentacao: i%11===0 ? "Vencida" : "OK", ordemBase:i,
        // CMD002 seção 04: alguns veículos simulam intermitência de sinal,
        // pra demonstrar que falha de GPS gera revisão, não penalidade
        // automática direta (nunca GPS real — só rótulo da demonstração).
        demoSemSinal: (i%10===7),
      });
    }
    await DB.setAll("veiculos", veiculos);

    // CMD003 retificação — autorizações de condução: quem autoriza é o
    // proprietário do veículo (ou seu responsavelId), nunca a Operação. Cada
    // veículo nasce com os dois motoristas já cadastrados (titular e
    // cobrador) autorizados pelo próprio proprietário, preservando o
    // comportamento anterior (qualquer um dos dois podia "ser" o motorista
    // do veículo) agora formalizado como autorização explícita e auditável.
    const autorizacoesMotorista = [];
    veiculos.forEach(v=>{
      autorizacoesMotorista.push({ id:`aut_${v.id}_${v.motoristaId}`, veiculoId:v.id, motoristaId:v.motoristaId,
        autorizadoPorId:v.proprietarioId, status:"ativo", criadoEm:Date.now() });
      if(v.cobradorId && v.cobradorId!==v.motoristaId){
        autorizacoesMotorista.push({ id:`aut_${v.id}_${v.cobradorId}`, veiculoId:v.id, motoristaId:v.cobradorId,
          autorizadoPorId:v.proprietarioId, status:"ativo", criadoEm:Date.now() });
      }
    });
    await DB.setAll("autorizacoesMotorista", autorizacoesMotorista);
    await DB.setAll("sessoesCondutor", []); // sessão ativa de condução (1 por veículo, 1 por motorista)

    // Cobranças e financeiro: mensalidades de vários proprietários, parte
    // quitada e parte em aberto/atrasada — pra Financeiro não ficar vazio.
    const cobrancas = [];
    const financeiro = [];
    const hoje = new Date();
    for(let i=1;i<=10;i++){
      const quitado = i%3!==0;
      const venc = new Date(hoje.getFullYear(), hoje.getMonth(), 15).toISOString().slice(0,10);
      cobrancas.push({ id:`cob${i}`, cooperadoId:`prop${i}`, tipo:"Mensalidade", valor:800,
        referencia:`${hoje.getMonth()+1}/${hoje.getFullYear()}`, vencimento:venc,
        situacao: quitado?"Quitado":"Em aberto", pagoEm: quitado? venc : "", ts:Date.now()-i*86400000 });
      if(quitado){
        financeiro.push({ id:`fin${i}`, tipo:"Mensalidade", valor:800, descricao:`Cota proprietário ${i}`,
          data:venc, ts:Date.now()-i*86400000 });
      }
    }
    // taxas semanais fictícias de operação (saída/caixa da cooperativa)
    for(let w=1;w<=4;w++){
      financeiro.push({ id:`fin_taxa${w}`, tipo:"Taxa semanal", valor:150, descricao:"Taxa semanal de operação (rateada)",
        data: new Date(hoje.getFullYear(), hoje.getMonth(), w*7).toISOString().slice(0,10), ts:Date.now()-w*7*86400000 });
    }
    financeiro.push({ id:"fin_desp1", tipo:"Despesa", valor:-420, descricao:"Manutenção preventiva — frota", data:new Date(hoje.getFullYear(),hoje.getMonth(),5).toISOString().slice(0,10), ts:Date.now() });
    await DB.setAll("cobrancas", cobrancas);
    await DB.setAll("financeiro", financeiro);

    const penalidades = [];
    const substituicoes = [];
    const fiscalizacoes = [];
    const auditlog = [];
    const contestacoes = [];   // CMD002: contestação de penalidade (justificativa + evidência)
    const revisoes = [];       // CMD002: fila de revisão (GPS/sinal insuficiente -> não penaliza direto)

    await DB.setAll("penalidades", penalidades);
    await DB.setAll("substituicoes", substituicoes);
    await DB.setAll("fiscalizacoes", fiscalizacoes);
    await DB.setAll("auditlog", auditlog);
    await DB.setAll("contestacoes", contestacoes);
    await DB.setAll("revisoes", revisoes);

    localStorage.setItem(flag,"1");
    localStorage.setItem(verKey, String(SEED_VERSION));
  };

  // CMD002 — demonstração: reinicia por completo os dados desta cooperativa
  // (todas as coleções sob o prefixo COOP.COL) e regenera o cenário de 30
  // veículos acima. Nunca afeta outro prefixo (outra cooperativa/COOP.COL).
  window.reiniciarDemonstracao = async function(){
    const prefixo = C.COL;
    Object.keys(localStorage)
      .filter(k => k.startsWith(prefixo))
      .forEach(k => localStorage.removeItem(k));
    await window.seedIfEmpty();
  };

})();
