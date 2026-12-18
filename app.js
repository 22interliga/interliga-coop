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
  eye:      '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:   '<path d="M3 3l18 18"/><path d="M10.6 5.2A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a16.6 16.6 0 0 1-3.3 4.2M6.6 6.6C3.7 8.5 2 12 2 12s3.6 7 10 7a9.9 9.9 0 0 0 4-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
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
    // CMD005-F: com sincronização real a configuração é o documento
    // config/geral da cooperativa (coleção), na réplica própria dela.
    const bruto = JSON.parse(localStorage.getItem((COOP.COL_DADOS||COOP.COL)+"config")||"null");
    const salvo = Array.isArray(bruto) ? (bruto.find(o=>o && o.id==="geral") || null) : bruto;
    return { INTERVALO_MIN:COOP.INTERVALO_MIN, PRIMEIRA_SAIDA:COOP.PRIMEIRA_SAIDA,
      TOLERANCIA_MIN:COOP.TOLERANCIA_MIN, INTERVALO_PARADA_MIN:COOP.INTERVALO_PARADA_MIN,
      ...(salvo||{}) };
  }catch(e){ return COOP; }
}
function setConfig(cfg){
  if(COOP.SYNC_REAL){
    const { id, ...limpo } = cfg || {};
    localStorage.setItem((COOP.COL_DADOS||COOP.COL)+"config", JSON.stringify([{ ...limpo, id:"geral" }]));
    window.CoopSync?.gravarConfig(limpo);
    return;
  }
  localStorage.setItem(COOP.COL+"config", JSON.stringify(cfg));
}

/* CMD003 seção 02/07 — "resumo financeiro autorizado, com opção de ocultar
   valores": preferência por cooperativa (COOP.COL), persistida, igual ao
   perfil ativo. Qualquer tela pode chamar botaoOcultarValoresHTML() num
   card financeiro e depois toggleValoresOcultos() no clique — o valor em
   si (class="moneyval") continua no DOM, só fica borrado via CSS. */
function valoresOcultos(){ return localStorage.getItem(COOP.COL+"ocultarValores") === "1"; }
function aplicarOcultarValores(){ document.body.classList.toggle("valores-ocultos", valoresOcultos()); }
function toggleValoresOcultos(){
  localStorage.setItem(COOP.COL+"ocultarValores", valoresOcultos() ? "0" : "1");
  aplicarOcultarValores();
  $$(".toggle-valores").forEach(b => b.innerHTML = icon(valoresOcultos()?"eyeOff":"eye") + (valoresOcultos()?"Mostrar valores":"Ocultar valores"));
}
function botaoOcultarValoresHTML(){
  return `<button class="toggle-valores" onclick="toggleValoresOcultos()">${icon(valoresOcultos()?"eyeOff":"eye")}${valoresOcultos()?"Mostrar valores":"Ocultar valores"}</button>`;
}

/* perfil ativo */
function getRole(){ return localStorage.getItem(COOP.COL+"role") || "Administrador"; }
function setRole(r){ localStorage.setItem(COOP.COL+"role", r); }

/* Session / Login */
function setUser(user){ localStorage.setItem(COOP.COL+"user", JSON.stringify(user)); }
function getUser(){ try{ return JSON.parse(localStorage.getItem(COOP.COL+"user"))||null; }catch(e){ return null; } }
function logout(){
  localStorage.removeItem(COOP.COL+"user");
  const ir = () => { location.href="login.html"; };
  // CMD005-F: no acesso real, encerra a sessão no servidor e apaga a réplica
  // da cooperativa deste aparelho (avisando se há alterações não enviadas).
  if(window.GPSReal?.ativo?.()){
    const pend = window.CoopSync?.pendentes?.() || 0;
    if(pend && !confirm(pend+" alteração(ões) ainda não foram enviadas ao servidor. Sair mesmo assim e descartá-las?")) return;
    window.CoopSync?.limpar?.();
    window.GPSReal.sair().finally(ir);
    return;
  }
  ir();
}
function requireLogin(){ if(!getUser()) { location.href="login.html"; throw new Error("Not logged in"); } }

/* CMD002 seção 08 — perfis e segurança: cada página tem os perfis
   autorizados a abri-la. Acesso direto por URL com um perfil não permitido
   é bloqueado aqui (client-side — ver aviso em requireRole) e redirecionado
   para o painel do próprio perfil, nunca para uma página de outro perfil. */
const HOME_POR_PERFIL = {
  "Administrador":"index.html", "Presidente":"presidente.html", "Supervisor":"operacao.html",
  "Fiscal":"fiscal.html", "Proprietário":"proprietario.html", "Motorista":"motorista.html",
  // CMD005-E: conta institucional do painel TV (piloto) só abre o painel TV —
  // nenhuma página administrativa a aceita (não está em PAGE_ROLES).
  "Painel TV":"painel-tv.html",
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
// expostos em window só para o teste de cobertura do menu poder ler os
// mesmos dados que renderTop() usa (ver tests/test-menu-perfis.mjs) — NAV e
// PAGE_ROLES continuam sendo, na prática, só lidos, nunca escritos por
// nenhuma tela.
window.PAGE_ROLES = PAGE_ROLES;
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

// CMD003 — "CORREÇÃO OBRIGATÓRIA — MENU RESPONSIVO": validar de fato cada
// botão/menu dos 6 perfis, não só aparência. Testando ao vivo como
// Motorista e Proprietário, o menu abria (ícone virava "x", aria-expanded
// certo) mas ficava um <nav> VAZIO — motorista.html e proprietario.html
// nunca estiveram nesta lista, então os dois únicos perfis cujo PAGE_ROLES
// aponta só pra própria página ficavam sem nenhum link navegável no menu.
const NAV = [
  ["index.html","Painel","admin"],
  ["presidente.html","Presidencial","presidente"],
  ["operacao.html","Operação","operacao"],
  ["fiscal.html","Fiscal","fiscal"],
  ["proprietario.html","Meus Veículos","bus"],
  ["motorista.html","Minha Escala","badge"],
  ["cadastros.html","Cadastros","cadastros"],
  ["cobrancas.html","Cobranças","cobrancas"],
  ["financeiro.html","Financeiro","financeiro"],
  ["simulacao-comercial.html","Simulação Comercial","simulacao"],
];
window.NAV = NAV; // ver nota de window.PAGE_ROLES acima

function renderTop(active){
  const user = getUser();
  const opts = COOP.PERFIS.map(p=>`<option ${p===getRole()?"selected":""}>${p}</option>`).join("");
  const navVisivel = user ? NAV.filter(([h]) => (PAGE_ROLES[h]||[]).includes(user.tipo)) : NAV;
  const nav = navVisivel.map(([h,t,ic])=>`<a href="${h}" class="${h===active?"active":""}">${icon(ic)}${t}</a>`).join("");
  const rightSide = user
    ? `<span class="route-chip" title="${esc(user.nome)}">${icon("user")}${esc(user.nome)}</span><button class="btn sm" id="logoutBtn" aria-label="Sair">${icon("logout")}<span class="rotulo">Sair</span></button>`
    : `<span class="route-chip">Intervalo ${COOP.INTERVALO_MIN}min · 1ª ${COOP.PRIMEIRA_SAIDA}</span><select class="rolepick" id="rolepick" title="Perfil ativo">${opts}</select>`;
  document.body.insertAdjacentHTML("afterbegin", `
    <div class="demo-ribbon">${icon("warn")}Ambiente de demonstração — dados fictícios, sem GPS real</div>
    <div class="topbar">
      <div class="brand"><img class="brand-logo" src="marca-interliga.webp" width="36" height="36" alt="Interliga Tecnologia">
        <div>Interliga Coop<small>${esc(COOP.ROTA)}</small></div>
      </div>
      <button class="navToggle" id="navToggle" type="button" aria-controls="navMenu" aria-label="Abrir menu" aria-expanded="false">${icon("menu")}</button>
      <nav class="nav" id="navMenu" aria-label="Navegação do painel">${nav}</nav>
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
    navToggle.setAttribute("aria-label", open ? "Fechar menu" : "Abrir menu");
    navToggle.innerHTML = icon(open ? "close" : "menu");
  }
  navToggle.onclick = e => { e.stopPropagation(); setNavOpen(!navMenu.classList.contains("open")); };
  navMenu.querySelectorAll("a").forEach(a => a.addEventListener("click", () => setNavOpen(false)));
  document.addEventListener("click", e => {
    if(navMenu.classList.contains("open") && !navMenu.contains(e.target) && !navToggle.contains(e.target)) setNavOpen(false);
  });
  document.addEventListener("keydown", e => { if(e.key === "Escape" && navMenu.classList.contains("open")) { setNavOpen(false); navToggle.focus(); } });

  // CMD005-C — cabeçalho compacto: em vez de esconder o menu abaixo de uma
  // largura fixa (antes 1320px, o que recolhia até 2 itens num notebook),
  // mede se a barra cabe na tela; só recolhe no botão de menu quando não cabe.
  const topbar = navMenu.closest(".topbar");
  let medindo = false;
  function ajustarCabecalho(){
    if(medindo) return; medindo = true;
    const aberto = navMenu.classList.contains("open");
    topbar.classList.remove("compacta");
    const transborda = topbar.scrollWidth > topbar.clientWidth + 1 || navMenu.scrollWidth > navMenu.clientWidth + 1;
    topbar.classList.toggle("compacta", transborda);
    if(!transborda && aberto) setNavOpen(false);
    medindo = false;
  }
  ajustarCabecalho();
  addEventListener("resize", ajustarCabecalho);
  document.fonts?.ready?.then(ajustarCabecalho);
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
  aplicarOcultarValores();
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
// CMD005-C — cores padronizadas com o mapa: verde = em viagem (inclusive
// atrasado), azul = aguardando saída, amarelo = congestionamento, vermelho =
// pane ou ocorrência crítica, cinza = indisponível ou sem sinal.
const STATUS_FROTA = {
  "em-viagem":  { label:"Em viagem",    cor:"#15803d", chip:"go",    grupo:"viagem" },
  "atrasado":   { label:"Em viagem · atrasado", cor:"#15803d", chip:"warn", grupo:"viagem" }, // CMD005-E: chip âmbar para o atraso não se confundir com "Em viagem" (no mapa continua verde, como na legenda)
  "aguardando": { label:"Aguardando saída", cor:"#1d4ed8", chip:"brand", grupo:"aguardando" },
  "finalizado": { label:"Viagem concluída", cor:"#1d4ed8", chip:"brand", grupo:"aguardando" },
  "reserva":    { label:"Reserva",      cor:"#1d4ed8", chip:"brand", grupo:"aguardando" },
  "indisponivel":{ label:"Indisponível",cor:"#6b7280", chip:"mut",   grupo:"indisponivel" },
  "sem-sinal":  { label:"Sem sinal",    cor:"#6b7280", chip:"mut",   grupo:"indisponivel" },
  "sem-registro":{ label:"Sem registro",cor:"#6b7280", chip:"mut",   grupo:"indisponivel" },
};
const LEGENDA_FROTA = [
  ["#15803d","Verde","Em viagem (inclui atrasado)"],
  ["#1d4ed8","Azul","Aguardando saída (inclui reserva e viagem concluída)"],
  ["#facc15","Amarelo","Congestionamento informado"],
  ["#b91c1c","Vermelho","Pane ou ocorrência crítica"],
  ["#6b7280","Cinza","Indisponível, sem sinal ou sem registro"],
];

function frotaLegendaHTML(){
  return `<div class="frota-legend">${LEGENDA_FROTA.map(([cor,nome,desc])=>
    `<span><i style="background:${cor}"></i><b>${nome}</b>&nbsp;${desc}</span>`).join("")}</div>`;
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
        <td><b>${esc(l.veiculo?.prefixo||"—")}</b> <button class="btn ghost sm" data-mapa="${esc(l.veiculo?.id||"")}" title="Centralizar no mapa" style="padding:3px 6px;margin-left:4px">${icon("mapa")}</button></td>
        <td>${esc(l.veiculo?.placa||"—")}</td>
        <td>${esc(l.motoristaNome||"—")}</td>
        <td>${esc(l.proprietarioNome||"—")}</td>
        <td>${esc(l.sentido||"Candeias → Madre de Deus")}</td>
        <td class="num">${esc(l.saida||"—")}</td>
        <td class="num">${l.decorridoAB!=null? l.decorridoAB+"min" : "—"}</td>
        <td class="num">${esc(l.previsaoChegada||"—")}</td>
        <td><span class="chip ${st.chip}"><i></i>${rotuloStatusFrota(l)}</span></td>
        <td>${l.atualizadaEm? new Date(l.atualizadaEm).toLocaleTimeString("pt-BR") : "—"}</td>
      </tr>`;
    }).join("")}</tbody></table></div>`;
}

// CMD003 seção 02 — "ficha individual clicável dos veículos": modal
// compartilhado por Admin/Operação (Painel/Central de Controle), reaproveita
// os mesmos dados já carregados na tela (veiculos/pessoas), sem depender de
// nenhuma tela específica. O modal é criado sob demanda na primeira chamada.
async function abrirFichaVeiculo(veiculoId, veiculos, pessoas){
  const v = veiculos.find(x=>x.id===veiculoId);
  if(!v) return toast("Veículo não encontrado","stop");

  if(!$("#modalFichaVeiculo")){
    document.body.insertAdjacentHTML("beforeend", `
      <div class="modal-bg" id="modalFichaVeiculo"><div class="modal">
        <div class="m-h"><h3 id="fichaTitulo">Ficha do veículo</h3><button class="x" onclick="closeModal('modalFichaVeiculo')">×</button></div>
        <div class="m-b" id="fichaCorpo"></div>
      </div></div>`);
  }

  const [fila, penalidades] = await Promise.all([
    FILA.get(T.today()),
    DB.all("penalidades"),
  ]);
  const naFila = fila.find(f=>f.veiculoId===veiculoId);
  const penalidadesVeic = penalidades.filter(p=>p.veiculoId===veiculoId)
    .sort((a,b)=>(b.ts||0)-(a.ts||0)).slice(0,5);

  $("#fichaTitulo").textContent = `${v.prefixo} · ${v.modelo||""} ${v.marca||""}`.trim();
  $("#fichaCorpo").innerHTML = `
    <div class="grid g-2" style="gap:10px">
      <div><div class="k" style="font-size:11px;color:var(--muted)">PLACA</div><div>${esc(v.placa||"—")}</div></div>
      <div><div class="k" style="font-size:11px;color:var(--muted)">ANO</div><div>${esc(v.ano||"—")}</div></div>
      <div><div class="k" style="font-size:11px;color:var(--muted)">SITUAÇÃO</div><div>${sitChip(v.situacao)}</div></div>
      <div><div class="k" style="font-size:11px;color:var(--muted)">DOCUMENTAÇÃO</div><div>${esc(v.documentacao||"—")}</div></div>
      <div><div class="k" style="font-size:11px;color:var(--muted)">MOTORISTA</div><div>${esc(nameOf(pessoas,v.motoristaId))}</div></div>
      <div><div class="k" style="font-size:11px;color:var(--muted)">COBRADOR</div><div>${esc(nameOf(pessoas,v.cobradorId))}</div></div>
      <div><div class="k" style="font-size:11px;color:var(--muted)">PROPRIETÁRIO</div><div>${esc(nameOf(pessoas,v.proprietarioId))}</div></div>
      <div><div class="k" style="font-size:11px;color:var(--muted)">DIAS DE ESCALA</div><div>${esc(diasLabel(v.escalaDias))}</div></div>
    </div>
    <div style="margin-top:14px">
      <div class="k" style="font-size:11px;color:var(--muted);margin-bottom:6px">POSIÇÃO NA FILA HOJE</div>
      <div>${naFila ? `#${naFila.filaPosicao} — saída prevista ${naFila.paradas?.[0]?.previsto||"—"}${naFila.paradas?.[0]?.real?` (real ${naFila.paradas[0].real})`:""}` : "Não escalado hoje (reserva/folga)"}</div>
    </div>
    <div style="margin-top:14px">
      <div class="k" style="font-size:11px;color:var(--muted);margin-bottom:6px">ÚLTIMAS PENALIDADES</div>
      ${penalidadesVeic.length ? penalidadesVeic.map(p=>`<div class="list-row" style="padding:6px 0;font-size:13px">
          <b>${esc(p.data||"—")}</b> · ${esc(p.posicoes||0)} posições · ${esc(p.motivo||p.trecho||"—")}
        </div>`).join("") : `<div class="muted" style="font-size:13px">Sem penalidades registradas.</div>`}
    </div>`;
  openModal("modalFichaVeiculo");
}

// Monta as linhas da tabela de frota a partir do estado real da fila do dia
// (funciona com ou sem a simulação de telemetria rodando). posicoesSim
// (opcional) é o retorno do Simulador, usado só para refinar o status
// "em-viagem"/atraso em tempo real quando a simulação está ativa.
// CMD003 seção 07 — "substituir exclusão simples de lançamentos consolidados
// por estorno auditado": nunca apaga o lançamento original (preserva o
// histórico anual/saldo de abertura pedido na mesma seção) — marca-o como
// estornado e cria um 2º lançamento, de valor invertido, referenciando o
// original. O caixa consolidado soma os dois e fecha certo; o histórico
// mostra os dois lados da correção, não um buraco silencioso.
async function estornarLancamento(financeiroId,motivo=""){
  await window.Caixa?.exigirExercicioAberto(T.today());
  const original = await DB.get("financeiro", financeiroId);
  if(!original) throw new Error("Lançamento não encontrado.");
  if(original.status==="Pendente") throw new Error("Um lançamento pendente ainda não tem pagamento a estornar.");
  if(original.cobrancaId) throw new Error("Estorne este pagamento pelo painel de Cobranças.");
  if(original.estornadoEm) throw new Error("Este lançamento já foi estornado.");
  if(original.estornoDeId) throw new Error("Um estorno não pode ser estornado — lance um novo registro se precisar corrigir.");
  const estorno = {
    id: DB.uid(), tipo: original.tipo, valor: -Number(original.valor||0),
    descricao: `Estorno: ${original.descricao||original.tipo}`, data: T.today(),
    estornoDeId: original.id, motivo, ts: Date.now()
  };
  await DB.put("financeiro", estorno);
  original.estornadoEm = Date.now();
  await DB.put("financeiro", original);
  await logAuditAction?.("Estorno de lançamento financeiro", `id=${original.id} valor=${original.valor} descricao=${original.descricao||""}`);
  return estorno;
}

// CMD003 seção 04 — link/QR individual da viagem com validade e escopo:
// ver LINK_VIAGEM_SEGREDO em config.js para a ressalva de segurança.
function hashSimples(str){
  let h = 5381;
  for(let i=0;i<str.length;i++) h = ((h*33) ^ str.charCodeAt(i)) >>> 0;
  return h.toString(16);
}
function gerarTokenViagem(data, veiculoId, validoHoras){
  const horas = validoHoras ?? COOP.LINK_VIAGEM_VALIDADE_HORAS ?? 24;
  const expiraEm = Date.now() + horas*3600*1000;
  const assinatura = hashSimples(`${data}|${veiculoId}|${expiraEm}|${COOP.LINK_VIAGEM_SEGREDO}`);
  return { expiraEm, assinatura };
}
function validarTokenViagem(data, veiculoId, expiraEm, assinatura){
  if(!expiraEm || !assinatura) return { ok:false, motivo:"Link sem assinatura de validade (formato antigo)." };
  if(Date.now() > Number(expiraEm)) return { ok:false, motivo:"Link expirado." };
  const esperado = hashSimples(`${data}|${veiculoId}|${expiraEm}|${COOP.LINK_VIAGEM_SEGREDO}`);
  if(esperado !== assinatura) return { ok:false, motivo:"Link inválido para esta data/veículo." };
  return { ok:true };
}

// {veiculoId: motoristaId} de toda sessão de condução aberta agora — ver
// condutorAtivoPorVeiculo em montarLinhasFrota, abaixo.
async function condutoresAtivosMapa(){
  const sessoes = await DB.all("sessoesCondutor");
  const mapa = {};
  sessoes.forEach(s=>{ if(!s.encerradoEm) mapa[s.veiculoId] = s.motoristaId; });
  return mapa;
}

// condutorAtivoPorVeiculo (opcional, CMD003 retificação): mapa {veiculoId:
// motoristaId} da sessão de condução ATIVA agora (ver window.Sessoes em
// db.js), pré-calculado pelo chamador porque montarLinhasFrota é síncrona e
// Sessoes.* é assíncrona (lê DB). Sem o mapa, cai no motoristaId titular do
// veículo — mesmo comportamento de antes desta mudança.
function montarLinhasFrota(veiculos, filaDoDia, pessoas, posicoesSim, data, condutorAtivoPorVeiculo){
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
      saida = p0.real || p0.previsto; previsaoChegada = ultima.real || window.FILA?.previsao(row,row.paradas.length-1) || ultima.previsto;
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

      const pB = row.paradas[window.FILA?.indiceFiscal(row) ?? Math.min(COOP.PONTO_B_INDEX ?? 2, row.paradas.length-1)];
      if(p0.real){
        const baseAB = T.toMin(p0.real);
        const fimAB = pB.real ? T.toMin(pB.real) : Math.min(nowM, baseAB + (COOP.TEMPO_AB_MIN||20) + 60);
        decorridoAB = Math.max(0, fimAB - baseAB);
      }
    }

    return {
      veiculo: v, status, saida, previsaoChegada, decorridoAB,
      motoristaNome: nameOf(pessoas, condutorAtivoPorVeiculo?.[v.id] || v.motoristaId),
      proprietarioNome: nameOf(pessoas, v.proprietarioId),
      sentido: row?.sentido==="volta" ? "Madre de Deus → Candeias" : COOP.ROTA,
      atualizadaEm: sim?.atualizadaEm || null,
      atrasoMin: sim?.atrasoMin || 0,
      // CMD005-E: de onde vem o status — "registro" (check-in/saída real
      // gravada), "simulacao" (posição calculada pela escala) ou "escala"
      // (sem simulação nem registro). Permite às telas dizer "Concluída ·
      // simulação" em vez de "Viagem concluída" com a coluna Real vazia.
      origemStatus: row && (row.paradas.every(p=>p.real) || row.paradas[0].real) ? "registro" : sim ? "simulacao" : "escala",
    };
  });
}

// CMD005-E — rótulo da situação dizendo a ORIGEM quando importa: uma viagem
// "concluída" só pela escala simulada (sem check-in nem saída registrada)
// não pode parecer um registro real com a coluna "Real" vazia.
function rotuloStatusFrota(linha){
  const st = STATUS_FROTA[linha?.status] || STATUS_FROTA.aguardando;
  if(linha?.status==="finalizado" && linha.origemStatus!=="registro") return "Concluída · simulação";
  return st.label;
}

// CMD005-G — alternância das telas do painel TV (configuração da cooperativa).
const TELAS_TV = { alternar:"Alternar as duas telas", "1":"Fixar tela 1 (mapa)", "2":"Fixar tela 2 (fila)" };
function rotacaoTv(cfg = getConfig()){
  const s = Math.round(Number(cfg.TV_SEGUNDOS));
  return { segundos: s>=10 && s<=600 ? s : 20, tela: Object.hasOwn(TELAS_TV, cfg.TV_TELA) ? cfg.TV_TELA : "alternar" };
}
function rotacaoTvCamposHTML(){
  return `<div class="field"><label>Telas do painel TV</label><select class="input" name="tvTela">${Object.entries(TELAS_TV).map(([v,t])=>`<option value="${v}">${t}</option>`).join("")}</select></div>
    <div class="field"><label>Tempo de cada tela (segundos, 10 a 600)</label><input class="input" name="tvSegundos" type="number" min="10" max="600" required></div>`;
}
function preencherRotacaoTv(raiz){
  const r = rotacaoTv();
  raiz.querySelector("[name=tvTela]").value = r.tela; raiz.querySelector("[name=tvSegundos]").value = r.segundos;
}
function lerRotacaoTv(raiz){
  const r = rotacaoTv({ TV_TELA:raiz.querySelector("[name=tvTela]").value, TV_SEGUNDOS:raiz.querySelector("[name=tvSegundos]").value });
  return { TV_TELA:r.tela, TV_SEGUNDOS:r.segundos };
}
function salvarRotacaoTv(raiz){ setConfig({ ...getConfig(), ...lerRotacaoTv(raiz) }); }

// CMD005-G — logomarca da cooperativa: imagem pequena gravada no próprio
// cadastro (cooperativa/coop, campo `logo`), isolada por cooperativa e
// sincronizada como os demais dados. Só imagem rasterizada embutida: nunca
// endereço externo nem SVG.
const LOGO_COOP_MAX = 40000; // caracteres (documento sincronizado aceita 64 KB)
function logoCooperativa(coop){
  const l = coop?.logo;
  return typeof l==="string" && l.length<=LOGO_COOP_MAX && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(l) ? l : "";
}

function frotaKpisHTML(linhas){
  const cont = k => linhas.filter(l=>l.status===k).length;
  const kpis = [
    ["Frota cadastrada", linhas.length], ["Disponível", linhas.length-cont("indisponivel")],
    ["Em viagem", cont("em-viagem")+cont("atrasado")], // CMD005-E: atrasado também está em viagem
    ["Aguardando", cont("aguardando")],
    ["Atrasados", cont("atrasado")],
    ["Concluídas", cont("finalizado")], // CMD005-E: antes não entravam em nenhum indicador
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
