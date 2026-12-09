/* ============================================================
   APP — shell compartilhado (nav, perfil, toast, modal, utils)
   ============================================================ */
const $  = (s,r=document)=>r.querySelector(s);
const $$ = (s,r=document)=>[...r.querySelectorAll(s)];
const esc = s => String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const money = n => (n<0?"-":"")+"R$ "+Math.abs(Number(n||0)).toLocaleString("pt-BR",{minimumFractionDigits:2});

/* ============================================================
   ÍCONES — CMD002 seção 01: substitui emojis por ícones profissionais
   padronizados (SVG inline, sem CDN, herda a cor do texto via currentColor).
   ============================================================ */
const ICONS = {
  admin:    '<path d="M12 2 4 5v6c0 5 3.4 8.4 8 11 4.6-2.6 8-6 8-11V5l-8-3Z"/><path d="m9 12 2 2 4-4"/>',
  presidente:'<path d="M3 20h18"/><path d="M5 20V9l7-5 7 5v11"/><path d="M9 20v-6h6v6"/>',
  operacao: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".6" fill="currentColor"/>',
  fiscal:   '<path d="M7 3h10v18l-5-3-5 3Z"/><path d="M9 8h6M9 11h6"/>',
  cadastros:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 11h8M8 15h5"/>',
  cobrancas:'<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><path d="M7 15h4"/>',
  financeiro:'<path d="M12 2v20"/><path d="M17 6.5c0-1.9-2.2-3-5-3s-5 1.1-5 3 2.2 2.6 5 3 5 1.1 5 3-2.2 3-5 3-5-1.1-5-3"/>',
  simulacao:'<path d="M4 19h16"/><path d="M6 19V11M11 19V6M16 19v-9"/>',
  tv:       '<rect x="3" y="5" width="18" height="13" rx="2"/><path d="M9 21h6M12 18v3"/>',
  mapa:     '<path d="m9 4-6 2v14l6-2 6 2 6-2V4l-6 2-6-2Z"/><path d="M9 4v14M15 6v14"/>',
  bus:      '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M3 11h18"/><circle cx="7.5" cy="19" r="1.5"/><circle cx="16.5" cy="19" r="1.5"/>',
  lock:     '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  logout:   '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="M10 17l5-5-5-5"/><path d="M15 12H3"/>',
  user:     '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 5-6 8-6s6.5 2 8 6"/>',
  clock:    '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  warn:     '<path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
  check:    '<path d="m4 12 6 6L20 6"/>',
  filter:   '<path d="M4 5h16M7 12h10M10 19h4"/>',
  fullscreen:'<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  qrcode:   '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM19 14h2v2h-2zM14 19h2v2h-2zM19 19h2v2h-2z"/>',
  play:     '<path d="M6 4l14 8-14 8V4Z"/>',
  pause:    '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>',
  reset:    '<path d="M3 12a9 9 0 1 1 3 6.7"/><path d="M3 18v-5h5"/>',
  search:   '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  camera:   '<path d="M4 8h3l2-2h6l2 2h3v11H4Z"/><circle cx="12" cy="13.5" r="3.2"/>',
  link:     '<path d="M9 15 15 9"/><path d="M10 7l1.4-1.4a3.5 3.5 0 1 1 5 5L15 12"/><path d="M14 17l-1.4 1.4a3.5 3.5 0 1 1-5-5L9 12"/>',
  audit:    '<path d="M9 3h6l3 3v15H6V6Z"/><path d="M9 11h6M9 15h4"/><circle cx="17" cy="16" r="3"/><path d="m19 18 1.5 1.5"/>',
  menu:     '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close:    '<path d="M6 6l12 12M18 6 6 18"/>',
  flag:     '<path d="M6 21V4h12l-3 4 3 4H6"/>',
  stop:     '<path d="M8 3h8l5 5v8l-5 5H8l-5-5V8Z"/><path d="M12 9v4"/><circle cx="12" cy="16" r=".6" fill="currentColor"/>',
  key:      '<circle cx="8" cy="15" r="4"/><path d="M11 12 20 3M16 7l3 3M18 5l3 3"/>',
  badge:    '<circle cx="12" cy="8" r="4"/><path d="M6 21v-2a6 6 0 0 1 12 0v2"/>',
  clipboard:'<rect x="6" y="4" width="12" height="17" rx="1.5"/><path d="M9 4V3h6v1"/><path d="M9 10h6M9 14h6"/>',
  signal:   '<path d="M4 20h2v-6H4zM9 20h2v-10H9zM14 20h2v-14h-2zM19 20h2v-18h-2"/>',
};
function icon(name, cls=""){
  const d = ICONS[name];
  if(!d) return "";
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
}

/* correção CMD001-B: operacao.html/motorista.html/proprietario.html chamavam
   FILA.build(date, ROTA_PADRAO) com um global que nunca existiu — só
   COOP.ROTA_PADRAO. Expor o alias evita ReferenceError nessas páginas. */
const ROTA_PADRAO = COOP.ROTA_PADRAO;

/* correção CMD001-B: index.html chamava getConfig() sem essa função existir
   em lugar nenhum — ficava em erro silencioso (catch do boot). Implementada
   aqui, isolada por cooperativa via COOP.COL (mesma lógica do DB/localStorage). */
function getConfig(){
  try{
    const salvo = JSON.parse(localStorage.getItem(COOP.COL+"config")||"null");
    return { INTERVALO_MIN:COOP.INTERVALO_MIN, PRIMEIRA_SAIDA:COOP.PRIMEIRA_SAIDA,
      TOLERANCIA_MIN:COOP.TOLERANCIA_MIN, INTERVALO_PARADA_MIN:COOP.INTERVALO_PARADA_MIN,
      ...(salvo||{}) };
  }catch(e){ return COOP; }
}
function setConfig(cfg){ localStorage.setItem(COOP.COL+"config", JSON.stringify(cfg)); }

/* perfil ativo */
function getRole(){ return localStorage.getItem(COOP.COL+"role") || "Administrador"; }
function setRole(r){ localStorage.setItem(COOP.COL+"role", r); }

/* Session / Login */
function setUser(user){ localStorage.setItem(COOP.COL+"user", JSON.stringify(user)); }
function getUser(){ try{ return JSON.parse(localStorage.getItem(COOP.COL+"user"))||null; }catch(e){ return null; } }
function logout(){ localStorage.removeItem(COOP.COL+"user"); location.href="login.html"; }
function requireLogin(){ if(!getUser()) { location.href="login.html"; throw new Error("Not logged in"); } }

/* CMD002 seção 08 — perfis e segurança: cada página tem os perfis
   autorizados a abri-la. Acesso direto por URL com um perfil não permitido
   é bloqueado aqui (client-side — ver aviso em requireRole) e redirecionado
   para o painel do próprio perfil, nunca para uma página de outro perfil. */
const HOME_POR_PERFIL = {
  "Administrador":"index.html", "Presidente":"presidente.html", "Supervisor":"operacao.html",
  "Fiscal":"fiscal.html", "Proprietário":"proprietario.html", "Motorista":"motorista.html",
};
const PAGE_ROLES = {
  "index.html":        ["Administrador"],
  "presidente.html":   ["Presidente","Administrador"],
  "operacao.html":      ["Supervisor","Administrador"],
  "fiscal.html":        ["Fiscal","Administrador"],
  "proprietario.html":  ["Proprietário","Administrador"],
  "motorista.html":     ["Motorista","Administrador"],
  "cadastros.html":     ["Administrador","Supervisor"],
  "cobrancas.html":     ["Administrador","Presidente"],
  "financeiro.html":    ["Administrador","Presidente"],
  "simulacao-comercial.html": ["Administrador","Presidente"],
};
// Retorna true se o perfil logado pode abrir `page`; redireciona para o
// painel do próprio perfil quando não pode. NUNCA deve ser apresentado como
// segurança real: é um guarda de navegação no navegador do próprio usuário,
// sem backend conferindo nada — qualquer pessoa com acesso ao DevTools pode
// contornar. Autorização de produção de verdade exige um backend validando
// a sessão a cada leitura/escrita, o que esta demonstração não tem.
function requireRole(page){
  const permitido = PAGE_ROLES[page];
  if(!permitido) return true;
  const user = getUser();
  if(!user) return true; // requireLogin() já cuida de mandar pro login
  if(permitido.includes(user.tipo)) return true;
  toast("Esta tela não está disponível para o perfil "+user.tipo, "stop");
  location.href = HOME_POR_PERFIL[user.tipo] || "login.html";
  return false;
}

const NAV = [
  ["index.html","Painel","admin"],
  ["presidente.html","Presidencial","presidente"],
  ["operacao.html","Operação","operacao"],
  ["fiscal.html","Fiscal","fiscal"],
  ["cadastros.html","Cadastros","cadastros"],
  ["cobrancas.html","Cobranças","cobrancas"],
  ["financeiro.html","Financeiro","financeiro"],
  ["simulacao-comercial.html","Simulação Comercial","simulacao"],
];

function renderTop(active){
  const user = getUser();
  const opts = COOP.PERFIS.map(p=>`<option ${p===getRole()?"selected":""}>${p}</option>`).join("");
  const navVisivel = user ? NAV.filter(([h]) => (PAGE_ROLES[h]||[]).includes(user.tipo)) : NAV;
  const nav = navVisivel.map(([h,t,ic])=>`<a href="${h}" class="${h===active?"active":""}">${icon(ic)}${t}</a>`).join("");
  const rightSide = user
    ? `<span class="route-chip">${icon("user")}${esc(user.nome)}</span><button class="btn sm" id="logoutBtn">${icon("logout")}Sair</button>`
    : `<span class="route-chip">Intervalo ${COOP.INTERVALO_MIN}min · 1ª ${COOP.PRIMEIRA_SAIDA}</span><select class="rolepick" id="rolepick" title="Perfil ativo">${opts}</select>`;
  document.body.insertAdjacentHTML("afterbegin", `
    <div class="demo-ribbon">${icon("warn")}Ambiente de demonstração — dados fictícios, sem GPS real</div>
    <div class="topbar">
      <div class="brand">${icon("bus")}
        <div>Interliga Coop<small>${esc(COOP.ROTA)}</small></div>
      </div>
      <button class="navToggle" id="navToggle" type="button" aria-label="Abrir menu" aria-expanded="false">${icon("menu")}</button>
      <nav class="nav" id="navMenu">${nav}</nav>
      <span class="spacer"></span>
      ${rightSide}
    </div>`);
  if(user){ $("#logoutBtn").onclick = logout; }
  else $("#rolepick").onchange = e => { setRole(e.target.value); toast("Perfil: "+e.target.value); };

  // CMD003 — correção obrigatória do menu: o botão de três barras precisa
  // abrir/fechar em todos os perfis, fechar ao escolher um item ou tocar
  // fora dele, e nunca ficar por cima de outro elemento sem responder a clique.
  const navToggle = $("#navToggle"), navMenu = $("#navMenu");
  function setNavOpen(open){
    navMenu.classList.toggle("open", open);
    navToggle.setAttribute("aria-expanded", open ? "true" : "false");
    navToggle.innerHTML = icon(open ? "close" : "menu");
  }
  navToggle.onclick = e => { e.stopPropagation(); setNavOpen(!navMenu.classList.contains("open")); };
  navMenu.querySelectorAll("a").forEach(a => a.addEventListener("click", () => setNavOpen(false)));
  document.addEventListener("click", e => {
    if(navMenu.classList.contains("open") && !navMenu.contains(e.target) && !navToggle.contains(e.target)) setNavOpen(false);
  });
  document.addEventListener("keydown", e => { if(e.key === "Escape") setNavOpen(false); });
}

/* toast */
function toast(msg,type=""){
  let w = $(".toast-wrap");
  if(!w){ w=document.createElement("div"); w.className="toast-wrap"; document.body.appendChild(w); }
  const t=document.createElement("div"); t.className="toast "+type; t.textContent=msg;
  w.appendChild(t); setTimeout(()=>t.remove(),2600);
}

/* modal simples: monta a partir de um id */
function openModal(id){ $("#"+id)?.classList.add("open"); }
function closeModal(id){ $("#"+id)?.classList.remove("open"); }
document.addEventListener("click",e=>{ if(e.target.classList?.contains("modal-bg")) e.target.classList.remove("open"); });

/* status → chip */
function sitChip(s){
  const m={Ativo:"go","Manutenção":"warn",Suspenso:"stop",Inativo:"mut"};
  return `<span class="chip ${m[s]||"mut"}"><i></i>${esc(s)}</span>`;
}
function nameOf(list,id){ const p=list.find(x=>x.id===id); return p?p.nome:"—"; }
function diasLabel(dias){ return (dias||[]).map(d=>COOP.DIAS[d]).join(" · ")||"—"; }

/* boot padrão das páginas */
async function boot(active, fn){
  await seedIfEmpty();
  requireLogin();
  if(!requireRole(active)) return;
  renderTop(active);
  if(!COOP.USE_FIRESTORE){
    document.body.insertAdjacentHTML("beforeend","");
  }
  try{ await fn(); }catch(e){ console.error(e); toast("Erro ao carregar","stop"); }
}

/* ============================================================
   CENTRAL DE CONTROLE OPERACIONAL — CMD002 seção 02.
   Tabela de frota compartilhada por Admin e Operação: prefixo, placa,
   motorista, proprietário, sentido, horário de saída, tempo decorrido A–B,
   previsão de chegada, última atualização — com filtro por status e
   legenda. Clicar numa linha centraliza o mapa (via callback onFocar).
   ============================================================ */
const STATUS_FROTA = {
  "em-viagem":  { label:"Em viagem",    cor:"var(--go)",    chip:"go" },
  "aguardando": { label:"Aguardando",   cor:"var(--warn)",  chip:"warn" },
  "finalizado": { label:"Finalizado",   cor:"#98a2b2",      chip:"mut" },
  "atrasado":   { label:"Atrasado",     cor:"var(--stop)",  chip:"stop" },
  "indisponivel":{ label:"Indisponível",cor:"#5b6673",      chip:"mut" },
  "sem-sinal":  { label:"Sem sinal",    cor:"#9a6300",      chip:"warn" },
  "reserva":    { label:"Reserva",      cor:"var(--brand)", chip:"brand" },
  "sem-registro":{ label:"Sem registro",cor:"#5b6673",      chip:"mut" },
};

function frotaLegendaHTML(){
  return `<div class="frota-legend">${Object.entries(STATUS_FROTA).map(([k,s])=>
    `<span><i style="background:${s.cor}"></i>${s.label}</span>`).join("")}</div>`;
}

// linhas: array de {veiculo, pessoa(motorista), proprietario, status,
// previsto, real, atrasoMin, atualizadaEm, sentido}
function frotaTabelaHTML(linhas, filtroStatus){
  const visiveis = filtroStatus && filtroStatus!=="todos" ? linhas.filter(l=>l.status===filtroStatus) : linhas;
  if(!visiveis.length) return `<div class="table-empty">Nenhum veículo neste filtro.</div>`;
  return `<div class="table-responsive"><table class="table"><thead><tr>
    <th>Prefixo</th><th>Placa</th><th>Motorista</th><th>Proprietário</th><th>Sentido</th>
    <th>Saída</th><th>Decorrido A–B</th><th>Previsão chegada</th><th>Status</th><th>Última atualização</th>
    </tr></thead><tbody>${visiveis.map(l=>{
      const st = STATUS_FROTA[l.status] || STATUS_FROTA.aguardando;
      return `<tr data-veiculo="${esc(l.veiculo?.id||"")}" style="cursor:pointer">
        <td><b>${esc(l.veiculo?.prefixo||"—")}</b></td>
        <td>${esc(l.veiculo?.placa||"—")}</td>
        <td>${esc(l.motoristaNome||"—")}</td>
        <td>${esc(l.proprietarioNome||"—")}</td>
        <td>${esc(l.sentido||"Candeias → Madre de Deus")}</td>
        <td class="num">${esc(l.saida||"—")}</td>
        <td class="num">${l.decorridoAB!=null? l.decorridoAB+"min" : "—"}</td>
        <td class="num">${esc(l.previsaoChegada||"—")}</td>
        <td><span class="chip ${st.chip}"><i></i>${st.label}</span></td>
        <td>${l.atualizadaEm? new Date(l.atualizadaEm).toLocaleTimeString("pt-BR") : "—"}</td>
      </tr>`;
    }).join("")}</tbody></table></div>`;
}

// Monta as linhas da tabela de frota a partir do estado real da fila do dia
// (funciona com ou sem a simulação de telemetria rodando). posicoesSim
// (opcional) é o retorno do Simulador, usado só para refinar o status
// "em-viagem"/atraso em tempo real quando a simulação está ativa.
function montarLinhasFrota(veiculos, filaDoDia, pessoas, posicoesSim, data){
  const porVeiculoId = Object.fromEntries(filaDoDia.map(f=>[f.veiculoId,f]));
  const nowM = T.now();
  // CMD003 seção 01 — correção de "viagens antigas presas": esta função
  // sempre comparou o relógio de AGORA com o horário previsto da fila, o
  // que só faz sentido para o dia de hoje. operacao.html deixa escolher
  // qualquer data no seletor; numa data passada, "agora" nem está no mesmo
  // dia do horário previsto, e a conta de atraso virava um número sem
  // sentido — ora mostrando "No horário", ora "Atrasado" pra sempre, mesmo
  // sem nenhuma viagem real registrada naquele dia antigo. Datas que não
  // são hoje não usam comparação de horário: ou já foi registrado (real)
  // e finalizado, ou fica "Sem registro" (passado) / "Aguardando" (futuro).
  const ehHoje = (data || T.today()) === T.today();
  return veiculos.map(v=>{
    const row = porVeiculoId[v.id];
    const sim = posicoesSim && posicoesSim[v.id];
    let status, saida=null, previsaoChegada=null, decorridoAB=null;

    if(v.situacao !== "Ativo"){
      status = "indisponivel";
    } else if(!row){
      status = "reserva"; // ativo mas não escalado hoje
    } else {
      const p0 = row.paradas[0];
      const ultima = row.paradas[row.paradas.length-1];
      saida = p0.previsto; previsaoChegada = ultima.previsto;
      const finalizado = row.paradas.every(p=>p.real);
      if(finalizado) status = "finalizado";
      else if(!ehHoje) status = data < T.today() ? "sem-registro" : "aguardando";
      else if(sim) status = v.demoSemSinal && sim.atrasoMin>0 ? "sem-sinal" : sim.status==="em-viagem" ? (sim.atrasoMin>0?"atrasado":"em-viagem") : sim.status;
      else if(p0.real) status = "em-viagem";
      // CMD002 seção 11 — correção do bug de "atrasado" indefinido: antes,
      // qualquer viagem sem check-in real e cujo horário previsto (fixo,
      // ancorado na 1ª saída da manhã) já tivesse passado no relógio real
      // virava "Atrasado" para sempre, mesmo fora da simulação — como o
      // dia de demonstração é todo simulado, isso marcava a frota inteira
      // como atrasada o dia todo. Sem a simulação rodando, o status correto
      // é apenas "Aguardando": o atraso de verdade só existe depois que o
      // dia é iniciado (sim.atrasoMin, calculado pelo Simulador).
      else status = "aguardando";

      const pB = row.paradas[Math.min(COOP.PONTO_B_INDEX ?? 2, row.paradas.length-1)];
      if(p0.real){
        const baseAB = T.toMin(p0.real);
        const fimAB = pB.real ? T.toMin(pB.real) : Math.min(nowM, baseAB + (COOP.TEMPO_AB_MIN||20) + 60);
        decorridoAB = Math.max(0, fimAB - baseAB);
      }
    }

    return {
      veiculo: v, status, saida, previsaoChegada, decorridoAB,
      motoristaNome: nameOf(pessoas, v.motoristaId),
      proprietarioNome: nameOf(pessoas, v.proprietarioId),
      sentido: COOP.ROTA,
      atualizadaEm: sim?.atualizadaEm || null,
      atrasoMin: sim?.atrasoMin || 0,
    };
  });
}

function frotaKpisHTML(linhas){
  const cont = k => linhas.filter(l=>l.status===k).length;
  const kpis = [
    ["Frota ativa", linhas.length],
    ["Em viagem", cont("em-viagem")],
    ["Aguardando", cont("aguardando")],
    ["Atrasados", cont("atrasado")],
    ["Indisponível", cont("indisponivel")],
    ["Sem sinal", cont("sem-sinal")],
  ];
  return `<div class="frota-kpis">${kpis.map(([label,v])=>`<div class="k-card"><b>${v}</b><span>${label}</span></div>`).join("")}</div>`;
}

// ===== AUDITORIA =====
async function logAuditAction(acao, detalhe = "") {
  const user = getUser();
  if(!user) return;
  
  const log = {
    id: `audit_${Date.now()}`,
    usuario: user.nome,
    tipo: user.tipo,
    acao: acao,
    detalhe: detalhe,
    ts: new Date().toISOString()
  };
  
  await DB.put("auditlog", log);
}
