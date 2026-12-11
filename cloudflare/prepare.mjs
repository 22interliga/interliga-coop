import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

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
  'index.html', 'cadastros.html', 'cobrancas.html', 'financeiro.html', 'fiscal.html',
  'motorista.html', 'presidente.html', 'isolamento.html', 'simulacao-comercial.html', 'viagem.html',
  'manifest.json', 'icon.svg', 'marca-interliga.webp', 'transporte-coop.webp',
];
for (const nome of copiarDireto) copyFileSync(new URL(nome, root), new URL(nome, assets));
copyFileSync(new URL('gps-real.js', import.meta.url), new URL('gps-real.js', assets));

const patch = (nome, pares) => {
  let html = readFileSync(new URL(nome, root), 'utf8');
  for (const [de, para] of pares) {
    if (!html.includes(de)) throw new Error(`Âncora não encontrada em ${nome}: ${de.slice(0, 60)}`);
    html = html.replace(de, para);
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
  '<div id="mapaContainer" style="height:420px;border-radius:10px;overflow:hidden"></div>',
  '<div id="mapaContainer" style="height:420px;border-radius:10px;overflow:hidden"></div>\n        <div id="gpsRealLista" class="gps-real-lista" style="font-size:13px;color:#4a5570;margin-top:6px"></div>',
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
  'mapaProp = Mapa.criar("mapaContainer", (rota.paradas||[]).sort((a,b)=>a.ordem-b.ordem), rota.tracado);',
  'mapaProp = Mapa.criar("mapaContainer", (rota.paradas||[]).sort((a,b)=>a.ordem-b.ordem), rota.tracado);\n  window.GPSReal?.acompanhar(mapaProp);',
], [
  '<script src="mapa.js"></script>',
  '<script src="mapa.js"></script>\n<script src="gps-real.js"></script>',
]]);

console.log('Assets preparados em cloudflare/assets/ (interface comercial completa + ponte GPSReal).');
