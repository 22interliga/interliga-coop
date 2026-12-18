/* ============================================================
   SYNC-REAL — CMD005-F: sincronização centralizada (D1) dos módulos
   operacionais. Só existe na implantação do Worker (injetado por
   cloudflare/prepare.mjs logo depois de db.js em TODAS as páginas);
   a demonstração oficial (GitHub Pages) nunca o carrega.

   Sem sessão real: não faz nada — a demonstração continua 100% local.
   Com sessão real (login institucional ou credencial de aparelho do
   painel TV):
   - os dados passam a usar uma réplica local PRÓPRIA da cooperativa
     ("coopreal_<tenant>_"), separada da demonstração ("coop_candeias_");
   - toda gravação (DB.put/del/setAll) das coleções sincronizadas entra
     numa fila de envio, mandada em lote com a versão em que se baseou;
   - a cada 15 s (60 s com a aba oculta) baixa só o que mudou desde o
     último cursor; sem internet guarda as alterações e reenvia ao voltar;
   - conflito (outro aparelho gravou antes) ou recusa: o servidor
     prevalece, a coleção é recarregada e a tela avisa;
   - a simulação de posições NÃO roda: posição é só GPS real.
   ============================================================ */
(function(){
  const C = window.COOP, D = window.DB;
  if(!C || !D) return;
  const KEY_SESSAO = "interligaCoopRealAuth";      // sessionStorage (gps-real.js)
  const KEY_TV = "interligaCoopTvDispositivo";     // localStorage (aparelho do painel TV)

  // Credencial de aparelho chegando pelo link de pareamento (#dispositivo=...)
  try{
    const m = /[#&]dispositivo=(tvd_[a-f0-9]{64})/.exec(location.hash);
    if(m){
      localStorage.setItem(KEY_TV, JSON.stringify({ token:m[1] }));
      history.replaceState(null, "", location.pathname + location.search); // o token sai da barra de endereço
    }
  }catch(e){ /* sem localStorage: segue em demonstração */ }

  function ler(store, k){ try{ return JSON.parse(store.getItem(k)) || null; }catch(e){ return null; } }
  function credencial(){
    const s = ler(sessionStorage, KEY_SESSAO);
    if(s && s.token && s.exp > Date.now()) return { token:s.token, tenant:s.tenant||"", role:s.role, nome:s.name, tipo:"sessao" };
    const tv = ler(localStorage, KEY_TV);
    if(tv && tv.token) return { token:tv.token, tenant:tv.tenant||"", role:"tv", nome:tv.nome||"Painel TV", tipo:"dispositivo", expira:tv.expiry };
    return null;
  }
  const cred = credencial();
  if(!cred) return;

  // Sem tenant conhecido (sessão anterior a esta versão ou aparelho recém
  // pareado): descobre no servidor e recarrega uma única vez.
  if(!cred.tenant){
    C.SYNC_REAL = true; C.COL_DADOS = "coopreal_pendente_";
    fetch("/sessao", { headers:{ Authorization:"Bearer "+cred.token }, cache:"no-store" })
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(s => {
        if(cred.tipo === "dispositivo") localStorage.setItem(KEY_TV, JSON.stringify({ token:cred.token, tenant:s.tenant, nome:s.dispositivo?.nome }));
        else { const x = ler(sessionStorage, KEY_SESSAO); x.tenant = s.tenant; sessionStorage.setItem(KEY_SESSAO, JSON.stringify(x)); }
        location.reload();
      })
      .catch(st => { if(st === 401 && cred.tipo === "dispositivo") localStorage.removeItem(KEY_TV); });
    return;
  }

  const limpo = s => String(s||"").replace(/[^A-Za-z0-9_-]/g,"");
  const PREFIXO_COOP = "coopreal_" + limpo(cred.tenant) + "_";
  // CMD005-G: o proprietário tem réplica própria neste aparelho — nunca
  // reaproveita a da cooperativa inteira nem a de outro proprietário.
  const PREFIXO = cred.role === "proprietario" ? PREFIXO_COOP + "prop_" + limpo(cred.nome) + "_" : PREFIXO_COOP;
  if(cred.role === "proprietario"){
    const antiga = ler(localStorage, PREFIXO_COOP + "_sync");
    if(antiga && !(antiga.pendentes||[]).length && Date.now() - (antiga.ultimaSinc||0) > 120000)
      Object.keys(localStorage).filter(x => x.startsWith(PREFIXO_COOP) && !x.startsWith(PREFIXO_COOP+"prop_")).forEach(x => localStorage.removeItem(x));
  }
  C.SYNC_REAL = true;
  C.COL_DADOS = PREFIXO;
  C.SYNC_PAPEL = cred.role;

  /* ---------- permissões (espelho de cloudflare/sincronizacao.mjs) ---------- */
  const FILA_RE = /^fila_\d{4}-\d{2}-\d{2}$/;
  const COLECOES = ["veiculos","pessoas","rotas","cooperativa","autorizacoesMotorista","modalidade_dia","liberacoes",
    "substituicoes","turnosCondutor","fiscalizacoes","penalidades","revisoes","contestacoes","financeiro","cobrancas","auditlog","config"];
  const ESCRITA = {
    operacao:["veiculos","pessoas","rotas","cooperativa","fila","modalidade_dia","liberacoes","substituicoes","turnosCondutor","penalidades","revisoes","auditlog","config"],
    presidente:["financeiro","cobrancas","cooperativa","contestacoes","revisoes","auditlog","config"],
    fiscal:["fila","fiscalizacoes","penalidades","revisoes","auditlog"],
    proprietario:["autorizacoesMotorista","turnosCondutor","contestacoes","auditlog"],
    motorista:["auditlog"], tv:[],
  };
  const grupo = col => FILA_RE.test(col) ? "fila" : col;
  const sincronizada = col => COLECOES.includes(col) || FILA_RE.test(col);
  const podeGravar = col => (ESCRITA[cred.role]||[]).includes(grupo(col));

  /* ---------- estado local ---------- */
  const KEY_META = PREFIXO + "_sync";
  const meta = Object.assign({ cursor:0, versoes:{}, pendentes:[], ultimaSinc:0, conflitos:0 }, ler(localStorage, KEY_META) || {});
  const salvarMeta = () => { try{ localStorage.setItem(KEY_META, JSON.stringify(meta)); }catch(e){} };
  const k = (col,id) => col + "|" + id;
  const lerCol = col => ler(localStorage, PREFIXO + col) || [];
  const salvarCol = (col, arr) => localStorage.setItem(PREFIXO + col, JSON.stringify(arr));
  const opId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)+Math.random().toString(36).slice(2,12)).replace(/[^A-Za-z0-9_-]/g,"");
  const estado = { online:true, enviando:false, erro:"", ultimaFalha:0, tentativas:0, parado:false };

  function enfileirar(col, id, data){
    if(!sincronizada(col) || !podeGravar(col) || id == null) return;
    id = String(id);
    // junta com uma alteração ainda não enviada do mesmo documento
    const i = meta.pendentes.findIndex(p => p.col===col && p.id===id && !p.emEnvio);
    const op = { opId:opId(), col, id, data: data ? JSON.parse(JSON.stringify(data)) : null, base: meta.versoes[k(col,id)] || 0 };
    if(i >= 0) meta.pendentes[i] = { ...op, base: meta.pendentes[i].base }; else meta.pendentes.push(op);
    salvarMeta(); agendarEnvio(300);
  }

  /* ---------- a camada DB passa a registrar o que precisa ir ao servidor ---------- */
  const orig = { put:D.put, del:D.del, setAll:D.setAll };
  D.put = async function(col, obj){ const r = await orig.put.call(D, col, obj); enfileirar(col, r.id, r); return r; };
  D.del = async function(col, id){ await orig.del.call(D, col, id); enfileirar(col, id, null); };
  D.setAll = async function(col, arr){
    const antes = sincronizada(col) && podeGravar(col) ? Object.fromEntries(lerCol(col).map(o => [o.id, JSON.stringify(o)])) : null;
    await orig.setAll.call(D, col, arr);
    if(!antes) return;
    const novos = new Set();
    for(const o of arr){ if(o?.id==null) continue; novos.add(String(o.id)); if(antes[o.id] !== JSON.stringify(o)) enfileirar(col, o.id, o); }
    for(const id of Object.keys(antes)) if(!novos.has(id)) enfileirar(col, id, null);
  };

  // Base inicial: a réplica vem do servidor, nunca da semeadura fictícia.
  window.seedIfEmpty = async function(){ await sincronizar({ bloqueante:true }); };

  // Quem não pode gravar a fila (painel TV, motorista, proprietário,
  // presidente) só mostra a fila que a Operação montou — nunca inventa uma.
  if(window.FILA && !podeGravar("fila_2000-01-01")){
    const get = window.FILA.get.bind(window.FILA);
    window.FILA.build = async dateStr => get(dateStr);
    window.FILA.reindex = async (dateStr, arr) => arr;
  }

  /* ---------- rede ---------- */
  async function chamar(caminho, corpo){
    const r = await fetch(caminho, { method: corpo ? "POST":"GET", cache:"no-store",
      headers:{ Authorization:"Bearer "+cred.token, ...(corpo?{"Content-Type":"application/json"}:{}) },
      body: corpo ? JSON.stringify(corpo) : undefined });
    if(r.status === 401){ estado.parado = true; estado.erro = cred.tipo==="dispositivo"
      ? "Credencial do painel TV vencida ou revogada." : "Sessão vencida: entre novamente."; atualizarStatus(); throw new Error(estado.erro); }
    const v = await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(v.error || ("Falha "+r.status));
    return v;
  }

  function aplicar(docs){
    const porCol = {};
    for(const d of docs) (porCol[d.col] ||= []).push(d);
    for(const [col, lista] of Object.entries(porCol)){
      const arr = lerCol(col);
      for(const d of lista){
        meta.versoes[k(col,d.id)] = d.version;
        // alteração local ainda não enviada: preserva até o servidor decidir
        if(meta.pendentes.some(p => p.col===col && p.id===d.id)) continue;
        const i = arr.findIndex(o => String(o.id) === String(d.id));
        if(d.deleted){ if(i >= 0) arr.splice(i,1); }
        else if(i >= 0) arr[i] = d.data; else arr.push(d.data);
      }
      salvarCol(col, arr);
    }
    return Object.keys(porCol);
  }

  async function puxar(){
    const alteradas = new Set(), parcial = meta.cursor > 0;
    for(let voltas=0; voltas<40; voltas++){
      const r = await chamar("/dados/mudancas?desde="+meta.cursor);
      aplicar(r.docs).forEach(c => alteradas.add(c));
      meta.cursor = r.cursor; salvarMeta();
      if(!r.mais) break;
    }
    // CMD005-G: mudou a frota do proprietário — refaz a réplica do zero, para
    // trazer o histórico do veículo recebido e retirar o do transferido.
    if(cred.role === "proprietario" && parcial && alteradas.has("veiculos") && !meta.pendentes.length){
      Object.keys(localStorage).filter(x => x.startsWith(PREFIXO) && x !== KEY_META).forEach(x => localStorage.removeItem(x));
      meta.cursor = 0; meta.versoes = {};
      (await puxar()).forEach(c => alteradas.add(c));
    }
    return [...alteradas];
  }

  // Recarrega uma coleção inteira do servidor (após conflito ou recusa).
  async function recarregar(cols){
    for(const col of cols){
      const servidor = [];
      for(let desde=0, voltas=0; voltas<40; voltas++){
        const r = await chamar("/dados/mudancas?desde="+desde+"&col="+encodeURIComponent(col));
        servidor.push(...r.docs.filter(d => d.col===col));
        desde = r.cursor; if(!r.mais) break;
      }
      const vivos = new Map();
      for(const d of servidor){ meta.versoes[k(col,d.id)] = d.version; if(d.deleted) vivos.delete(d.id); else vivos.set(d.id, d.data); }
      salvarCol(col, [...vivos.values()]);
    }
    salvarMeta();
  }

  async function enviar(){
    if(estado.enviando || !meta.pendentes.length) return [];
    estado.enviando = true;
    const lote = meta.pendentes.slice(0, 50);
    lote.forEach(p => p.emEnvio = true); salvarMeta();
    const recarregarCols = new Set(), avisos = [];
    try{
      const r = await chamar("/dados/lote", { ops: lote.map(({opId,col,id,data,base}) => ({opId,col,id,data,base})) });
      for(const res of r.resultados){
        const i = meta.pendentes.findIndex(p => p.opId === res.opId);
        const p = meta.pendentes[i];
        if(i >= 0) meta.pendentes.splice(i,1);
        if(res.status === "ok" || res.status === "duplicado"){
          meta.versoes[k(res.col,res.id)] = res.version;
          // próxima alteração do mesmo documento parte da versão nova
          meta.pendentes.filter(q => q.col===res.col && q.id===res.id).forEach(q => q.base = res.version);
        }else{
          recarregarCols.add(res.col);
          if(res.status === "conflito"){ meta.conflitos++; avisos.push("Outro aparelho alterou "+res.col.replace(/_/g," ")+" antes; os dados foram atualizados. Confira e refaça, se preciso."); }
          else avisos.push("Alteração não permitida para este acesso ("+res.col+"): desfeita.");
        }
      }
      estado.tentativas = 0; estado.online = true; estado.erro = "";
    }catch(e){
      lote.forEach(p => delete p.emEnvio);
      throw e;
    }finally{ estado.enviando = false; salvarMeta(); }
    if(recarregarCols.size){ await recarregar([...recarregarCols]); }
    avisos.slice(0,2).forEach(a => window.toast ? toast(a, "stop") : console.warn(a));
    return [...recarregarCols];
  }

  let timer = null, primeira = null;
  async function sincronizar(opcoes = {}){
    if(estado.parado) return;
    if(opcoes.bloqueante && primeira) return primeira;
    const execucao = (async () => {
      try{
        const enviadas = await enviar();
        const recebidas = await puxar();
        meta.ultimaSinc = Date.now(); salvarMeta();
        estado.online = true; estado.erro = ""; estado.tentativas = 0;
        const cols = [...new Set([...enviadas, ...recebidas])];
        if(cols.length) document.dispatchEvent(new CustomEvent("coop-dados-atualizados", { detail:{ cols } }));
      }catch(e){
        if(!estado.parado){ estado.online = false; estado.erro = "Sem conexão: "+(meta.pendentes.length||0)+" alteração(ões) guardada(s) neste aparelho."; estado.tentativas++; estado.ultimaFalha = Date.now(); }
      }
      atualizarStatus();
    })();
    if(opcoes.bloqueante) primeira = execucao;
    await execucao;
  }

  function intervalo(){
    if(!estado.online) return Math.min(60000, 5000 * Math.pow(2, Math.min(estado.tentativas, 4))); // reconexão: 5 s, 10 s, 20 s, 40 s, 60 s
    return document.hidden ? 60000 : 15000;
  }
  function agendarEnvio(ms){ clearTimeout(timer); timer = setTimeout(ciclo, ms); }
  async function ciclo(){ await sincronizar(); if(!estado.parado) agendarEnvio(intervalo()); }

  window.addEventListener("online", () => agendarEnvio(200));
  document.addEventListener("visibilitychange", () => { if(!document.hidden) agendarEnvio(500); });

  /* ---------- indicador discreto de sincronização ---------- */
  function atualizarStatus(){
    const alvo = document.getElementById("gpsRealFaixa") || document.querySelector(".demo-strip") || document.querySelector("[data-sync-status]");
    if(!alvo) return;
    let el = alvo.querySelector(".coop-sync-status");
    if(!el){ el = document.createElement("span"); el.className = "coop-sync-status"; el.setAttribute("role","status"); alvo.append(" ", el); }
    const hora = meta.ultimaSinc ? new Date(meta.ultimaSinc).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit",second:"2-digit"}) : "—";
    const tipo = estado.parado ? "erro" : !estado.online ? "offline" : meta.pendentes.length ? "pendente" : "ok";
    el.dataset.tipo = tipo;
    el.textContent = estado.parado ? "· " + estado.erro
      : !estado.online ? "· Reconectando… " + (meta.pendentes.length ? meta.pendentes.length + " alteração(ões) guardada(s)" : "")
      : "· Dados sincronizados às " + hora + (meta.pendentes.length ? " · enviando " + meta.pendentes.length : "");
  }

  window.CoopSync = {
    ativo: true, tenant: cred.tenant, papel: cred.role, tipo: cred.tipo,
    sincronizar, pendentes: () => meta.pendentes.length, estado: () => ({ ...estado, pendentes: meta.pendentes.length, cursor: meta.cursor, ultimaSinc: meta.ultimaSinc, conflitos: meta.conflitos }),
    podeGravar, gravarConfig: cfg => enfileirar("config", "geral", { ...cfg, id:"geral" }),
    limpar(){ Object.keys(localStorage).filter(x => x.startsWith(PREFIXO)).forEach(x => localStorage.removeItem(x)); },
    chamar,
  };

  /* ---------- gestão das credenciais dos painéis TV (Operação/Presidência) ---------- */
  function montarGestaoTv(){
    if(cred.tipo !== "sessao" || !["operacao","presidente"].includes(cred.role)) return;
    if(!/(operacao|presidente)\.html$/.test(location.pathname)) return;
    const destino = document.querySelector(".wrap") || document.querySelector("main") || document.body;
    const box = document.createElement("details");
    box.className = "card mt coop-tv-gestao";
    box.innerHTML = `<summary class="card-h"><h3>Painéis TV · credencial do aparelho</h3></summary>
      <div class="card-b">
        <p class="hint">Cada TV recebe uma credencial própria, <b>somente leitura</b>, com validade definida aqui. Ela dispensa login a cada 8 horas e pode ser revogada a qualquer momento. O link aparece uma única vez: abra-o no navegador da TV.</p>
        <form data-novo class="form-grid" style="max-width:640px">
          <div class="field"><label>Nome do painel</label><input class="input" name="name" maxlength="60" required placeholder="TV da recepção"></div>
          <div class="field"><label>Validade (dias)</label><input class="input" name="dias" type="number" min="1" max="365" value="30" required></div>
          <div class="field"><button class="btn primary">Gerar credencial</button></div>
        </form>
        <div data-link role="status" aria-live="polite"></div>
        <div data-lista class="mt"></div>
        <form data-rotacao class="form-grid mt" style="max-width:640px">${window.rotacaoTvCamposHTML()}
          <div class="field"><button class="btn">Salvar exibição da TV</button></div></form>
      </div>`;
    destino.append(box);
    const rotacao = box.querySelector("[data-rotacao]");
    rotacao.onsubmit = e => { e.preventDefault(); salvarRotacaoTv(rotacao); window.toast?.("Exibição da TV atualizada em todos os painéis"); };
    const lista = box.querySelector("[data-lista]"), link = box.querySelector("[data-link]");
    const data = t => t ? new Date(t).toLocaleString("pt-BR") : "—";
    async function carregar(){
      try{
        const itens = await chamar("/tv/dispositivos");
        lista.innerHTML = itens.length ? "" : '<div class="table-empty">Nenhum painel TV pareado.</div>';
        for(const d of itens){
          const linha = document.createElement("div"); linha.className = "list-row";
          const txt = document.createElement("span");
          txt.innerHTML = "<b></b><br><span class='muted' style='font-size:12px'></span>";
          txt.querySelector("b").textContent = d.name;
          txt.querySelector("span").textContent = (d.ativo ? "Ativa até " + data(d.expiry) : d.revoked ? "Revogada em " + data(d.revoked) : "Vencida em " + data(d.expiry))
            + " · último acesso " + data(d.lastSeen) + " · criada por " + d.createdBy;
          linha.append(txt);
          if(d.ativo){
            const b = document.createElement("button"); b.type = "button"; b.className = "btn ghost sm"; b.textContent = "Revogar";
            b.onclick = async () => { if(!confirm("Revogar a credencial de \""+d.name+"\"? A TV para de receber dados na hora.")) return;
              try{ await chamar("/tv/dispositivos/revogar", { id:d.id }); carregar(); }catch(e){ window.toast?.(e.message,"stop"); } };
            linha.append(b);
          }
          lista.append(linha);
        }
      }catch(e){ lista.textContent = e.message; }
    }
    box.querySelector("[data-novo]").onsubmit = async e => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      try{
        const r = await chamar("/tv/dispositivos", { name:f.get("name"), dias:Number(f.get("dias")) });
        const url = location.origin + "/painel-tv.html#dispositivo=" + r.token;
        link.innerHTML = '<p><b>Link de pareamento (mostrado só agora):</b></p><input class="input" readonly style="width:100%"><p class="hint">Válido até ' + data(r.expiry) + '. Não envie por canal público.</p>';
        link.querySelector("input").value = url;
        e.currentTarget.reset(); carregar();
      }catch(err){ link.textContent = err.message; }
    };
    box.addEventListener("toggle", () => { if(box.open){ preencherRotacaoTv(rotacao); carregar(); } });
  }

  document.addEventListener("DOMContentLoaded", () => { atualizarStatus(); montarGestaoTv(); agendarEnvio(intervalo()); });
})();
