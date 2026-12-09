/* ============================================================
   CONFIG — Cooperativa de Transporte Alternativo
   ------------------------------------------------------------
   Para gravar no Firestore (projeto interliga-app), cole abaixo
   o config do seu projeto e mude USE_FIRESTORE para true.
   Enquanto estiver false, o sistema grava em localStorage
   (dados de teste) — dá pra abrir e testar sem configurar nada.
   O prefixo COL isola os dados desta cooperativa das demais.
   ============================================================ */
window.COOP = {
  USE_FIRESTORE: false,               // troque para true depois de colar o firebaseConfig
  COL: "coop_candeias_",              // prefixo das coleções deste cliente
  firebaseConfig: {
    // apiKey: "...", authDomain: "interliga-app.firebaseapp.com",
    // projectId: "interliga-app", ...
  },

  COOPERATIVA: "Cooperativa Candeias ↔ Madre de Deus",
  ROTA: "Candeias (BA) → Madre de Deus (BA)",

  // Operação
  INTERVALO_MIN: 10,                  // intervalo padrão entre saídas
  PRIMEIRA_SAIDA: "05:00",            // horário da 1ª saída
  TOLERANCIA_MIN: 3,                  // atraso tolerado antes de marcar "atrasado"
  // CMD002 seção 11 — correção do "atraso indefinido": o horário previsto é
  // fixo (ancorado em PRIMEIRA_SAIDA), então fora da janela real da operação
  // o relógio do navegador fica sempre "depois" do previsto. Acima deste
  // tanto de minutos sem check-in, o painel deixa de chamar de "Atrasado"
  // (que sugere uma viagem ainda em curso) — é tratado como viagem antiga/
  // não realizada, não uma viagem atual atrasada indefinidamente.
  ATRASO_MAX_EXIBICAO_MIN: 180,
  INTERVALO_PARADA_MIN: 15,           // intervalo entre paradas (saída → parada 1 → parada 2...)
  ROTA_PADRAO: "rota_candeias_madre",  // id da rota padrão

  PERFIS: ["Administrador","Presidente","Supervisor","Fiscal","Proprietário","Motorista"],
  TIPOS_PESSOA: ["Proprietário","Motorista","Supervisor","Fiscal","Presidente","Administrador"],
  SITUACOES: ["Ativo","Manutenção","Suspenso","Inativo"],
  DIAS: ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"],
  OCORRENCIAS: ["Pane","Acidente","Atraso","Multa interna","Falta","Revisão","Documentação","Outra"],
  MOTIVOS_SUB: ["Quebra","Manutenção","Problema mecânico","Documentação","Acidente","Falta do motorista","Outro"],

  // CMD002 — fiscalização inteligente: pontos A (saída), B (fiscalização
  // intermediária) e C (destino) são os 3 pontos de CONTROLE sobre a rota
  // física (que pode ter mais paradas, usadas só pelo mapa). O trecho A→B
  // tem tempo de referência configurável (penaliza atraso); o trecho B→C
  // é fiscalizado (registra chegada), mas não gera penalidade por tempo.
  PONTO_A_INDEX: 0,            // índice da parada que é o ponto A (saída)
  PONTO_B_INDEX: 2,            // índice da parada que é o ponto B (fiscalização)
  PONTO_C_INDEX: 4,            // índice da parada que é o ponto C (destino)
  TEMPO_AB_MIN: 20,            // minutos de referência A→B, editável em Admin

  // Janela da fiscalização PRESENCIAL (a automática/digital roda sempre,
  // inclusive fora dessa janela — ver CMD002 seção 04).
  FISCAL_PRESENCIAL: { dias:[1,2,3,4,5], inicio:"06:30", fim:"16:00", feriados:[] },

  // Regras de penalidade sujeitas à aprovação do presidente — ficam
  // visíveis e configuráveis em Admin > Configurações, nunca decididas
  // silenciosamente pelo sistema.
  PENALIDADE_ARREDONDAMENTO: "floor",            // floor | ceil | round (minutos fracionados)
  PENALIDADE_FILA_INSUFICIENTE: "maximo-disponivel", // maximo-disponivel | so-registra

  // CMD003 seção 04 — "proteger links individuais e QR Codes...com validade
  // e escopo por viagem": assina o link de acompanhamento (viagem.html) com
  // um hash simples + expiração, pra não ficar um link eterno que vale pra
  // qualquer data/veículo só de trocar a querystring. Isto NÃO é segurança
  // de produção (o segredo roda no próprio navegador, visível a quem abrir
  // o código-fonte) — numa operação real, a assinatura teria que ser gerada
  // por um backend com um segredo que o cliente nunca vê.
  LINK_VIAGEM_SEGREDO: "demo-interliga-coop-2026",
  LINK_VIAGEM_VALIDADE_HORAS: 24,
};
