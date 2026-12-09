/* ============================================================
   TELEMETRIA — wrapper de navegador para a política aprovada em
   outputs/telemetria-cmd001-a.mjs (CMD001-A, Codex). As três funções
   abaixo são a MESMA lógica, copiada linha a linha — nada foi
   reinterpretado. Isso existe só porque o resto do app carrega
   scripts comuns (<script src>), não módulos ES, então o .mjs
   original não pode ser importado direto pelas páginas HTML.
   A cópia "oficial" para testes automatizados continua sendo o
   arquivo outputs/telemetria-cmd001-a.mjs — não este.
   ============================================================ */
(function(){
  function classificarLocalizacao({
    amostra, agora, conectado, falhaGps, limiteAtualMs, limiteSinalMs,
  }) {
    if (amostra?.origem === 'simulacao') return 'simulacao';
    if (!amostra) return 'sem-sinal';

    const { capturadaEm, recebidaEm } = amostra;
    if (![agora, capturadaEm, recebidaEm].every(Number.isFinite) ||
        capturadaEm > recebidaEm || recebidaEm > agora) return 'sem-sinal';

    const idade = agora - capturadaEm;
    if (falhaGps || idade >= limiteSinalMs) return 'sem-sinal';
    if (!conectado || idade >= limiteAtualMs) return 'ultima-conhecida';
    return 'atualizada';
  }

  function autorizarColeta({ sessao, viagem, agora }) {
    return Boolean(
      sessao?.perfil === 'motorista' &&
      viagem?.ativa === true &&
      sessao.cooperativaId &&
      sessao.cooperativaId === viagem.cooperativaId &&
      sessao.motoristaId &&
      sessao.motoristaId === viagem.motoristaId &&
      agora >= viagem.inicioAutorizado &&
      agora < viagem.fimAutorizado
    );
  }

  function intervaloEnvioMs({ pertoDePonto, emMovimento }) {
    if (pertoDePonto) return 5_000;
    return emMovimento ? 15_000 : 45_000;
  }

  window.Telemetria = { classificarLocalizacao, autorizarColeta, intervaloEnvioMs };
})();
