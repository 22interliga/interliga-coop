import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

/* CMD004-E (correção) — a interface publicada antes era só o painel-gps.html
   mínimo. Agora o Worker serve a interface comercial completa aprovada no
   CMD003/CMD004 (os mesmos arquivos da candidata, copiados tal como estão),
   com um pequeno roteiro de integração aplicado SÓ nesta cópia de implantação
   — nunca nos arquivos originais em work/, que continuam exatamente como
   foram revisados (e podem seguir para main sem nenhuma referência a este
   piloto). A integração injeta só a ponte GPSReal (login real + mapa real)
   nas 4 telas que têm mapa/login; fila, financeiro, cadastros, cobranças e
   fiscalização continuam exatamente como já aprovados, sem nenhuma mudança. */

const root = new URL('../', import.meta.url), assets = new URL('./assets/', import.meta.url);
mkdirSync(assets, { recursive: true });

const copiarDireto = [
  'styles.css', 'acesso.css', 'acesso.js', 'config.js', 'db.js', 'app.js', 'mapa.js',
  'modalidade.js', 'penalidades.js', 'simulador.js', 'telemetria.js',
  'ocorrencias-ui.js',
  'index.html', 'cadastros.html', 'cobrancas.html', 'financeiro.html',
  'isolamento.html', 'simulacao-comercial.html', 'viagem.html',
  'manifest.json', 'icon.svg', 'marca-interliga.webp', 'transporte-coop.webp',
];
for (const nome of copiarDireto) copyFileSync(new URL(nome, root), new URL(nome, assets));
copyFileSync(new URL('gps-real.js', import.meta.url), new URL('gps-real.js', assets));
copyFileSync(new URL('sync-real.js', import.meta.url), new URL('sync-real.js', assets));

// Alguns arquivos da candidata estão em LF, outros em CRLF (histórico misto
// de edições) — a âncora tolera \r opcional antes de cada \n para não
// depender da terminação de linha de cada arquivo.
const patch = (nome, pares) => {
  let html = readFileSync(new URL(nome, root), 'utf8');
  for (const [de, para] of pares) {
    const re = new RegExp(de.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\n/g, '\\r?\\n'), 'g');
    const achados = html.match(re);
    if (!achados || achados.length !== 1) throw new Error(`Âncora não encontrada (ou duplicada) em ${nome}: ${de.slice(0, 60)}`);
    html = html.replace(re, () => para);
  }
  writeFileSync(new URL(nome, assets), html);
};

patch('login.html', [[
  '    <p class="access-note">A seleção acima vale apenas para a demonstração. O acesso institucional depende de autenticação própria.</p>\n  </section>',
  `    <p class="access-note">A seleção acima vale apenas para a demonstração. O acesso institucional depende de autenticação própria.</p>
    <details class="access-institucional">
      <summary>Acesso institucional · piloto GPS real</summary>
      <form id="loginReal">
        <label>Usuário<input class="input" name="name" autocomplete="username" required></label>
        <label>Senha<input class="input" name="password" type="password" autocomplete="current-password" required></label>
        <button class="btn mt">Entrar</button>
      </form>
      <p id="loginRealStatus" class="access-note"></p>
    </details>
  </section>`,
], [
  '<script src="acesso.js"></script>\n</body>',
  `<script src="acesso.js"></script>
<script src="gps-real.js"></script>
<script>
  document.getElementById("loginReal").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget); e.currentTarget.elements.password.value = "";
    try{ await GPSReal.login(f.get("name"), f.get("password")); }
    catch(err){ document.getElementById("loginRealStatus").textContent = err.message; }
  };
</script>
</body>`,
], [
  '<link rel="stylesheet" href="acesso.css">',
  '<link rel="stylesheet" href="acesso.css">\n<style>.access-institucional{margin-top:16px;border-top:1px solid #e4e7ee;padding-top:12px}.access-institucional summary{cursor:pointer;font-weight:700;color:#2a3f86}</style>',
]]);

patch('operacao.html', [[
  '<div id="mapaContainer" class="mapa-amplo"></div>',
  '<div id="mapaContainer" class="mapa-amplo"></div>\n        <div id="gpsRealLista" class="gps-real-lista" style="font-size:13px;color:#4a5570;margin-top:6px"></div>',
], [
  'mapaOp = Mapa.criar("mapaContainer", (rota.paradas||[]).sort((a,b)=>a.ordem-b.ordem), rota.tracado);',
  'mapaOp = Mapa.criar("mapaContainer", (rota.paradas||[]).sort((a,b)=>a.ordem-b.ordem), rota.tracado);\n    window.GPSReal?.acompanhar(mapaOp, "gpsRealLista");',
], [
  '<script src="mapa.js"></script>',
  '<script src="mapa.js"></script>\n<script src="gps-real.js"></script>',
]]);

patch('painel-tv.html', [[
  'mapa = Mapa.criar("mapaContainer", (rota.paradas||[]).sort((a,b)=>a.ordem-b.ordem), rota.tracado);',
  'mapa = Mapa.criar("mapaContainer", (rota.paradas||[]).sort((a,b)=>a.ordem-b.ordem), rota.tracado);\n  window.GPSReal?.acompanhar(mapa);',
], [
  '<script src="mapa.js"></script>',
  '<script src="mapa.js"></script>\n<script src="gps-real.js"></script>',
]]);

patch('proprietario.html', [[
  '<div class="card"><div class="card-b"><div id="mapaContainer" class="mapa-amplo"></div></div></div>',
  `<div class="card"><div class="card-b"><div id="mapaContainer" class="mapa-amplo"></div></div></div>
    <div class="card mt" id="gpsRealTurnos" hidden>
      <div class="card-h"><h3>Turnos reais · piloto GPS</h3></div>
      <div class="card-b">
        <div id="gpsRealTurnoLista"></div>
        <form id="gpsRealTurnoForm" class="mt">
          <div class="field"><label>Veículo</label><select class="input" name="vehicle">
            <option value="PILOTO-01">PILOTO-01</option><option value="PILOTO-02">PILOTO-02</option><option value="PILOTO-03">PILOTO-03</option>
          </select></div>
          <div class="field"><label>Motorista</label><select class="input" name="driver">
            <option value="motorista">motorista</option><option value="motorista02">motorista02</option><option value="motorista03">motorista03</option>
          </select></div>
          <div class="field"><label>Sentido <select class="input" name="direction" required><option value="ida">Ida</option><option value="volta">Volta</option></select></label></div>
          <div class="field"><label>Duração (horas, até 8)</label><input class="input" name="horas" type="number" min="1" max="8" value="4" required></div>
          <button class="btn primary mt">Autorizar turno real</button>
        </form>
        <p id="gpsRealTurnoStatus" class="access-note"></p>
      </div>
    </div>`,
], [
  'mapaProp = Mapa.criar("mapaContainer", (rota.paradas||[]).sort((a,b)=>a.ordem-b.ordem), rota.tracado);',
  `mapaProp = Mapa.criar("mapaContainer", (rota.paradas||[]).sort((a,b)=>a.ordem-b.ordem), rota.tracado);
  window.GPSReal?.acompanhar(mapaProp);
  if(window.GPSReal?.ativo() && GPSReal.papel()==="proprietario") montarTurnosReais();`,
], [
  '<script src="mapa.js"></script>',
  `<script src="mapa.js"></script>
<script src="gps-real.js"></script>
<script>
async function montarTurnosReais(){
  const painel = document.getElementById("gpsRealTurnos"); if(!painel) return;
  painel.hidden = false;
  const atualizarLista = async () => {
    try{
      const frota = await GPSReal.chamar("/frota");
      document.getElementById("gpsRealTurnoLista").innerHTML = frota.map(f =>
        \`<div class="list-row"><span><b>\${f.vehicle}</b></span><b>\${f.driver?("em turno · "+f.driver):"sem turno"}</b></div>\`
      ).join("");
    }catch(e){ /* próxima atualização tenta de novo */ }
  };
  await atualizarLista();
  document.getElementById("gpsRealTurnoForm").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const horas = Number(f.get("horas")) || 4;
    const start = Date.now();
    const status = document.getElementById("gpsRealTurnoStatus");
    try{
      await GPSReal.autorizarTurno({ vehicle:f.get("vehicle"), driver:f.get("driver"), direction:f.get("direction"), start, end: start+horas*3600000 });
      status.textContent = "Turno real autorizado — já visível para o motorista e para o APK.";
      await atualizarLista();
    }catch(err){ status.textContent = err.message; }
  };
}
</script>`,
]]);

patch('motorista.html', [[
  '<link rel="stylesheet" href="styles.css">',
  '<link rel="stylesheet" href="styles.css">\n<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">',
], [
  '<script src="app.js"></script>\n<script src="penalidades.js"></script>',
  '<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>\n<script src="mapa.js"></script>\n<script src="app.js"></script>\n<script src="penalidades.js"></script>',
], [
  '<div class="banner">Demonstração com posições simuladas. GPS do motorista pendente.</div>',
  '<div class="banner" id="bannerMotorista">Demonstração com posições simuladas. GPS do motorista pendente.</div>',
], [
  '<div class="card mb" id="conducaoCard"></div>',
  `<div class="card mb" id="conducaoCard"></div>
  <div class="card mb" id="mapaMotoristaCard" hidden>
    <div class="card-h"><h3>Meu veículo agora</h3><span class="chip go"><i></i>GPS real</span></div>
    <div class="card-b">
      <div id="mapaMotorista" style="height:220px;border-radius:10px;overflow:hidden"></div>
      <div class="list-row mt"><span>Veículo</span><b id="mapaMotoristaPrefixo">—</b></div>
      <div class="list-row"><span>Sinal GPS</span><b id="mapaMotoristaGps">Aguardando transmissão do aplicativo…</b></div>
      <div class="list-row"><span>Tempo de turno</span><b id="mapaMotoristaTempo">—</b></div>
    </div>
  </div>`,
], [
  'boot("motorista.html", async ()=>{\n  const user = getUser();',
  `boot("motorista.html", async ()=>{
  const user = getUser();
  if(window.GPSReal?.ativo()){
    document.getElementById("bannerMotorista").textContent = "Acesso institucional · piloto GPS real. Use o aplicativo Android Interliga Coop Motorista para transmitir sua posição durante o turno autorizado.";
    ["#motTabs","#hoje","#semana","#penalidades"].forEach(sel=>{ const el=$(sel); if(el) el.style.display="none"; });
    let turno=null;
    try{
      turno = await GPSReal.chamar("/turno");
      $("#conducaoCard").innerHTML = turno
        ? \`<div class="card-h"><h3>Meu turno (GPS real)</h3><span class="chip go"><i></i>Autorizado</span></div>
           <div class="card-b">
             <div class="list-row"><span>Veículo</span><b>\${esc(turno.vehicle)}</b></div>
             <div class="list-row"><span>Início</span><b>\${new Date(turno.start).toLocaleString("pt-BR")}</b></div>
             <div class="list-row"><span>Término</span><b>\${new Date(turno.end).toLocaleString("pt-BR")}</b></div>
             <div class="hint mt">Abra o aplicativo no celular para transmitir a posição real.</div>
           </div>\`
        : \`<div class="card-h"><h3>Meu turno (GPS real)</h3></div><div class="card-b table-empty">Nenhum turno autorizado agora. Fale com o proprietário.</div>\`;
    }catch(e){ $("#conducaoCard").innerHTML = '<div class="card-b table-empty">Não foi possível consultar o turno real agora.</div>'; }
    if(turno){
      $("#mapaMotoristaCard").hidden = false;
      $("#mapaMotoristaPrefixo").textContent = turno.vehicle;
      try{
        const rota = await DB.get("rotas", COOP.ROTA_PADRAO);
        const mapaMotorista = Mapa.criar("mapaMotorista", (rota.paradas||[]).sort((a,b)=>a.ordem-b.ordem), rota.tracado);
        GPSReal.acompanhar(mapaMotorista);
      }catch(e){ /* mapa é um complemento visual — a condução não depende dele */ }
      const atualizarPainel = async () => {
        try{
          const { posicoes } = await GPSReal.obterPosicoes();
          const p = posicoes[turno.vehicle];
          $("#mapaMotoristaGps").textContent = !p ? "Sem sinal — inicie a transmissão no aplicativo Android."
            : p.fresh ? "Sinal atual" + (p.velocidadeKmh!=null ? (" · "+p.velocidadeKmh+" km/h") : "")
            : "Última posição conhecida (sinal perdido)";
        }catch(e){ $("#mapaMotoristaGps").textContent = "Não foi possível consultar o GPS agora."; }
      };
      atualizarPainel();
      setInterval(atualizarPainel, 15000);
      const atualizarTempo = () => {
        const min = Math.max(0, Math.floor((Date.now()-turno.start)/60000));
        $("#mapaMotoristaTempo").textContent = Math.floor(min/60)+"h "+String(min%60).padStart(2,"0")+"min de turno autorizado";
      };
      atualizarTempo();
      setInterval(atualizarTempo, 30000);
    }
    return;
  }`,
], [
  '<script src="app.js"></script>',
  '<script src="app.js"></script>\n<script src="gps-real.js"></script>',
]]);

patch('fiscal.html', [[
  '<script src="app.js"></script>',
  '<script src="app.js"></script>\n<script src="gps-real.js"></script>',
], [
  'mapaFiscal = Mapa.criar("mapaContainer", (ROTA.paradas||[]).slice().sort((a,b)=>a.ordem-b.ordem), ROTA.tracado);',
  'mapaFiscal = Mapa.criar("mapaContainer", (ROTA.paradas||[]).slice().sort((a,b)=>a.ordem-b.ordem), ROTA.tracado);\n  window.GPSReal?.acompanhar(mapaFiscal);',
]]);

patch('presidente.html', [[
  '<script src="app.js"></script>',
  '<script src="app.js"></script>\n<script src="gps-real.js"></script>',
], [
  'const mapa = Mapa.criar("mapaContainer", (rota.paradas||[]).sort((a,b)=>a.ordem-b.ordem), rota.tracado);',
  'const mapa = Mapa.criar("mapaContainer", (rota.paradas||[]).sort((a,b)=>a.ordem-b.ordem), rota.tracado);\n  window.GPSReal?.acompanhar(mapa);',
]]);

/* CMD005-F — sincronização centralizada: TODA página com dados (db.js)
   recebe sync-real.js logo depois de db.js (antes de app.js e do script da
   página) e gps-real.js, para que, com sessão real, os módulos operacionais
   usem a réplica sincronizada da cooperativa. Sem sessão real os dois não
   fazem nada. isolamento.html fica de fora: ela troca prefixos de propósito
   para demonstrar o isolamento da demonstração. */
const tagDb = /<script src="db\.js"><\/script>/;
for (const nome of readdirSync(assets).filter(n => n.endsWith('.html') && n !== 'isolamento.html')) {
  const alvo = new URL(nome, assets);
  let html = readFileSync(alvo, 'utf8');
  if (!tagDb.test(html) || html.includes('sync-real.js')) continue;
  const extra = '<script src="sync-real.js"></script>' + (html.includes('gps-real.js') ? '' : '\n<script src="gps-real.js"></script>');
  html = html.replace(tagDb, m => m + '\n' + extra);
  writeFileSync(alvo, html);
}

console.log('Assets preparados em cloudflare/assets/ (interface comercial completa + ponte GPSReal + sincronização real).');
