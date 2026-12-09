/* ============================================================
   PENALIDADES — motor configurável (CMD001-B).
   Regra padrão: a cada minuto de atraso além da tolerância, o veículo
   desce N posições na fila (N configurável). Vale para até
   PENALIDADE_MAX_VEICULOS veículos na frota desta prova (10 por padrão).
   Usado tanto pelo fiscal (fiscal.html, registro manual) quanto pela
   fiscalização digital automática (simulador.js, via telemetria).
   ============================================================ */
(function(){
  const PADRAO = {
    porMinutoAtraso: 1,      // posições na fila, por minuto de atraso acima da tolerância
    toleranciaMin: null,     // null = usa COOP.TOLERANCIA_MIN
    maxPosicoes: 9,          // nunca penaliza mais que (maxVeiculos-1) posições
    maxVeiculos: 10,
  };

  function config(){
    const cfg = typeof getConfig === "function" ? getConfig() : {};
    return {
      porMinutoAtraso: Number(cfg.PENALIDADE_POR_MIN ?? PADRAO.porMinutoAtraso),
      toleranciaMin: Number(cfg.TOLERANCIA_MIN ?? COOP.TOLERANCIA_MIN),
      maxPosicoes: Number(cfg.PENALIDADE_MAX_POSICOES ?? PADRAO.maxPosicoes),
      maxVeiculos: Number(cfg.PENALIDADE_MAX_VEICULOS ?? PADRAO.maxVeiculos),
    };
  }

  // atrasoMin: minutos entre o horário real/detectado e o previsto.
  function calcular(atrasoMin){
    const c = config();
    const excedente = Math.max(0, Math.floor(atrasoMin - c.toleranciaMin));
    if(excedente <= 0) return { aplicavel:false, posicoes:0 };
    const posicoes = Math.min(c.maxPosicoes, excedente * c.porMinutoAtraso);
    return { aplicavel: posicoes > 0, posicoes, excedente, config:c };
  }

  // Evita penalizar duas vezes o mesmo atraso (fiscal manual + detecção automática).
  async function jaPenalizado(dateStr, veiculoId, paradaId){
    const todas = await DB.all("penalidades");
    return todas.some(p => p.data === dateStr && p.veiculoId === veiculoId && p.paradaId === paradaId);
  }

  // aplica, registra e já reindexa a fila. Retorna null se não era o caso ou já tinha penalidade.
  async function aplicarSeNecessario({ dateStr, veiculoId, paradaId, atrasoMin, motivo, origem }){
    if(await jaPenalizado(dateStr, veiculoId, paradaId)) return null;
    const r = calcular(atrasoMin);
    if(!r.aplicavel) return null;

    const pena = {
      id: DB.uid(), data: dateStr, veiculoId, paradaId,
      posicoes: r.posicoes, atrasoMin: Math.round(atrasoMin),
      motivo: motivo || `Atraso de ${Math.round(atrasoMin)}min (regra: ${r.config.porMinutoAtraso} posição/min, tolerância ${r.config.toleranciaMin}min)`,
      origem: origem || "manual", ts: Date.now(),
    };
    await DB.put("penalidades", pena);
    await FILA.aplicarPenalidade(dateStr, veiculoId, r.posicoes);
    return pena;
  }

  window.Penalidades = { config, calcular, aplicarSeNecessario, jaPenalizado, PADRAO };
})();
