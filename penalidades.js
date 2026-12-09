/* ============================================================
   PENALIDADES — motor configurável (CMD001-B/CMD002).
   Regra padrão (pedido original do CMD001 e reafirmado na seção 12 do
   CMD002): a cada minuto de atraso além da tolerância, o veículo desce 10
   posições na fila (configurável em Admin > Configurações). O teto real de
   posições não é mais um número fixo: é sempre o tamanho da fila do dia
   menos 1 (nunca dá pra descer mais posições do que veículos existem) —
   ver filaInsuficiente() e FILA.aplicarPenalidade, que já clampa no mesmo
   limite. Usado tanto pelo fiscal (fiscal.html, registro manual) quanto
   pela fiscalização digital automática (simulador.js, via telemetria).
   ============================================================ */
(function(){
  const PADRAO = {
    porMinutoAtraso: 10,     // posições na fila, por minuto de atraso acima da tolerância
    toleranciaMin: null,     // null = usa COOP.TOLERANCIA_MIN
  };

  function config(){
    const cfg = typeof getConfig === "function" ? getConfig() : {};
    return {
      porMinutoAtraso: Number(cfg.PENALIDADE_POR_MIN ?? PADRAO.porMinutoAtraso),
      toleranciaMin: Number(cfg.TOLERANCIA_MIN ?? COOP.TOLERANCIA_MIN),
      arredondamento: cfg.PENALIDADE_ARREDONDAMENTO ?? COOP.PENALIDADE_ARREDONDAMENTO ?? "floor",
      filaInsuficiente: cfg.PENALIDADE_FILA_INSUFICIENTE ?? COOP.PENALIDADE_FILA_INSUFICIENTE ?? "maximo-disponivel",
    };
  }

  // CMD002 — minutos fracionados: regra configurável (sujeita à aprovação
  // do presidente), não decidida silenciosamente. "floor" (padrão) só conta
  // minuto cheio já decorrido; "ceil" já penaliza o minuto em curso; "round"
  // arredonda pro mais próximo.
  function arredondar(min, modo){
    if(modo==="ceil") return Math.ceil(min);
    if(modo==="round") return Math.round(min);
    return Math.floor(min);
  }

  // atrasoMin: minutos entre o horário real/detectado e o previsto.
  // trecho: "A-B" (penalizável, tempo de referência configurável) ou "B-C"
  // (fiscalizado, mas sem penalidade por tempo — CMD002 seção 04).
  // tetoPosicoes: teto REAL de posições, calculado por quem chama a partir
  // do tamanho da fila do dia (tamanho-1) — nunca um número fixo de
  // "veículos da prova": com 3 ou com 30 veículos na frota, o teto é sempre
  // o que a fila daquele dia permite (ver aplicarSeNecessario).
  function calcular(atrasoMin, trecho, tetoPosicoes){
    if(trecho === "B-C") return { aplicavel:false, posicoes:0, motivoNaoAplicavel:"trecho B→C não penaliza por tempo" };
    const c = config();
    const excedente = Math.max(0, arredondar(atrasoMin - c.toleranciaMin, c.arredondamento));
    if(excedente <= 0) return { aplicavel:false, posicoes:0 };
    const teto = Number.isFinite(tetoPosicoes) ? tetoPosicoes : 999;
    let posicoes = excedente * c.porMinutoAtraso;
    const cortado = posicoes > teto;
    posicoes = Math.min(teto, posicoes);
    return { aplicavel: posicoes > 0, posicoes, excedente, config:c, filaInsuficiente: cortado };
  }

  // Evita penalizar duas vezes o mesmo atraso (fiscal manual + detecção automática).
  async function jaPenalizado(dateStr, veiculoId, paradaId){
    const todas = await DB.all("penalidades");
    return todas.some(p => p.data === dateStr && p.veiculoId === veiculoId && p.paradaId === paradaId);
  }

  // aplica, registra e já reindexa a fila. Retorna null se não era o caso ou já tinha penalidade.
  // trecho: ver calcular(). sinal: classificação de Telemetria.classificarLocalizacao
  // (quando vier de detecção automática) — se não for "atualizada", não aplica
  // penalidade automática: registra uma REVISÃO pendente (CMD002 seção 04:
  // falha de GPS/perda de conexão/evidência insuficiente gera revisão, não
  // penalidade automática).
  async function aplicarSeNecessario({ dateStr, veiculoId, paradaId, atrasoMin, motivo, origem, trecho, sinal }){
    if(await jaPenalizado(dateStr, veiculoId, paradaId)) return null;

    if(origem === "telemetria-automatica" && sinal && sinal !== "atualizada"){
      await DB.put("revisoes", {
        id: DB.uid(), data: dateStr, veiculoId, paradaId, atrasoMin: Math.round(atrasoMin),
        sinal, motivo: `Atraso detectado (${Math.round(atrasoMin)}min), mas sinal de localização "${sinal}" — revisão manual necessária antes de penalizar.`,
        status: "pendente", ts: Date.now(),
      });
      return null;
    }

    const filaDoDia = await FILA.get(dateStr);
    const teto = Math.max(0, filaDoDia.length - 1);
    const r = calcular(atrasoMin, trecho, teto);
    if(!r.aplicavel) return null;

    const pena = {
      id: DB.uid(), data: dateStr, veiculoId, paradaId, trecho: trecho||"A-B",
      posicoes: r.posicoes, atrasoMin: Math.round(atrasoMin),
      motivo: motivo || `Atraso de ${Math.round(atrasoMin)}min (regra: ${r.config.porMinutoAtraso} posição/min, tolerância ${r.config.toleranciaMin}min)`,
      origem: origem || "manual", filaInsuficiente: !!r.filaInsuficiente, ts: Date.now(),
    };
    await DB.put("penalidades", pena);
    await FILA.aplicarPenalidade(dateStr, veiculoId, r.posicoes);
    return pena;
  }

  window.Penalidades = { config, calcular, aplicarSeNecessario, jaPenalizado, arredondar, PADRAO };
})();
