// CMD005-E — refinamento visual e operacional do piloto Interliga Coop.
// Cobre a lógica temporal corrigida (reancoragem da escala de demonstração,
// reindex preservando o início do dia), os indicadores e rótulos de status,
// o perfil restrito do painel TV e as garantias estáticas do painel TV
// (sem rolagem horizontal por construção, tela cheia única, Ocorrências
// fora do mapa).
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.join(here, "..");
const ler = f => fs.readFileSync(path.join(raiz, f), "utf8");

function criarLocalStorage(){
  const store = {};
  Object.defineProperties(store, {
    getItem:    { value(k){ return Object.prototype.hasOwnProperty.call(store,k) ? store[k] : null; } },
    setItem:    { value(k,v){ store[k] = String(v); } },
    removeItem: { value(k){ delete store[k]; } },
  });
  return store;
}

function contexto(){
  const COOP = {
    COL:"teste5e_", ROTA:"Candeias → Madre de Deus", ROTA_PADRAO:"r1", USE_FIRESTORE:false,
    PONTO_B_INDEX:2, TEMPO_AB_MIN:20, TOLERANCIA_MIN:3, ATRASO_MAX_EXIBICAO_MIN:180, PERFIS:[],
    PRIMEIRA_SAIDA:"05:00", INTERVALO_MIN:10, INTERVALO_PARADA_MIN:15,
  };
  const ctx = { COOP, console, localStorage: criarLocalStorage(), document:{ addEventListener(){} } };
  ctx.window = ctx;
  vm.createContext(ctx);
  for(const f of ["db.js","app.js","simulador.js"]) vm.runInContext(ler(f), ctx, { filename:f });
  return ctx;
}

const DATA = "2026-12-16";
const epoch = (h,m) => new Date(2026,11,16,h,m).getTime();
function filaDoDia(ctx, n, primeira="05:00", passo=10){
  const T = ctx.T;
  return Array.from({length:n}, (_,i) => ({
    id:"f"+i, veiculoId:"v"+i, filaPosicao:i+1,
    paradas:[0,1,2].map(pi => ({ parada:"p"+pi, ordem:pi+1, previsto:T.toHHMM(T.toMin(primeira)+i*passo+pi*15), real:"", registros:[] })),
  }));
}

test("CMD005-E reancoragem: escala já encerrada e sem registro real é trazida para o horário atual", async () => {
  const ctx = contexto();
  await ctx.DB.setAll(ctx.FILA.colFila(DATA), filaDoDia(ctx, 30));
  const r = await ctx.Simulador.ancorarDemoSeNecessario(DATA, epoch(14,0));
  assert.equal(r.ancorada, true);
  assert.equal(r.base, "13:58");
  const fila = (await ctx.FILA.get(DATA)).sort((a,b)=>a.filaPosicao-b.filaPosicao);
  assert.deepEqual(Array.from(fila, f=>f.veiculoId), Array.from({length:30},(_,i)=>"v"+i), "ordem da fila preservada");
  assert.equal(fila[0].paradas[0].previsto, "13:58");
  assert.equal(fila[1].paradas[0].previsto, "14:08", "intervalo entre saídas preservado");
  assert.equal(fila[0].paradas[2].previsto, "14:28", "intervalo entre paradas preservado");
  assert.equal(ctx.Simulador.ancoraDemo(DATA).base, "13:58");
  // e o simulador volta a ter veículo em viagem e aguardando (antes: tudo "finalizado")
  const coords = [{lat:0,lng:0},{lat:1,lng:1},{lat:2,lng:2}].map((c,i)=>({id:"p"+i,...c}));
  const st = fila.map(f => ctx.Simulador.posicao(DATA, f, coords, epoch(14,5))?.status);
  assert.ok(st.includes("em-viagem"), "há veículo em viagem");
  assert.ok(st.includes("aguardando"), "há veículo aguardando");
  assert.ok(!st.includes("finalizado"));
});

test("CMD005-E reancoragem: nunca mexe num dia com registro real (check-in, saída ou 2ª viagem)", async () => {
  for(const marcar of [f=>f.paradas[0].real="05:02", f=>f.paradas[1].registros=[{fiscal:"x"}], f=>f.viagemNum=2]){
    const ctx = contexto();
    const fila = filaDoDia(ctx, 5); marcar(fila[3]);
    await ctx.DB.setAll(ctx.FILA.colFila(DATA), fila);
    const r = await ctx.Simulador.ancorarDemoSeNecessario(DATA, epoch(20,0));
    assert.equal(r.ancorada, false);
    assert.equal(r.motivo, "registros-reais");
    assert.equal((await ctx.FILA.get(DATA)).find(f=>f.veiculoId==="v0").paradas[0].previsto, "05:00");
    assert.equal(ctx.Simulador.ancoraDemo(DATA), null);
  }
});

test("CMD005-E reancoragem: com a escala ainda válida, nada muda", async () => {
  const ctx = contexto();
  await ctx.DB.setAll(ctx.FILA.colFila(DATA), filaDoDia(ctx, 30));
  const r = await ctx.Simulador.ancorarDemoSeNecessario(DATA, epoch(7,0));
  assert.deepEqual([r.ancorada, r.motivo], [false, "escala-valida"]);
});

test("CMD005-E reancoragem: à noite comprime o intervalo para a escala não passar da meia-noite", async () => {
  const ctx = contexto();
  await ctx.DB.setAll(ctx.FILA.colFila(DATA), filaDoDia(ctx, 30));
  const r = await ctx.Simulador.ancorarDemoSeNecessario(DATA, epoch(23,0));
  assert.equal(r.ancorada, true);
  const fila = (await ctx.FILA.get(DATA)).sort((a,b)=>a.filaPosicao-b.filaPosicao);
  const inicios = fila.map(f=>ctx.T.toMin(f.paradas[0].previsto));
  for(let i=1;i<inicios.length;i++) assert.ok(inicios[i] > inicios[i-1], "saídas em ordem crescente, sem voltar a 00:xx");
  assert.ok(ctx.T.toMin(fila.at(-1).paradas[2].previsto) <= 1439);
});

test("CMD005-E reindex (penalidade/cenário) mantém o início atual da escala", async () => {
  const ctx = contexto();
  const fila = filaDoDia(ctx, 4, "19:58");
  await ctx.DB.setAll(ctx.FILA.colFila(DATA), fila);
  const r = await ctx.FILA.reindex(DATA, fila.slice().reverse(), 5);
  assert.equal(r[0].paradas[0].previsto, "19:58");
  assert.equal(r[1].paradas[0].previsto, "20:03");
  // fila vazia continua começando na PRIMEIRA_SAIDA
  assert.deepEqual(await ctx.FILA.reindex(DATA, []), []);
});

test("CMD005-E limparAncora remove a marca da reancoragem (Restaurar demonstração)", async () => {
  const ctx = contexto();
  await ctx.DB.setAll(ctx.FILA.colFila(DATA), filaDoDia(ctx, 3));
  await ctx.Simulador.ancorarDemoSeNecessario(DATA, epoch(21,0));
  assert.ok(ctx.Simulador.ancoraDemo(DATA));
  ctx.Simulador.limparAncora(DATA);
  assert.equal(ctx.Simulador.ancoraDemo(DATA), null);
});

test("CMD005-E indicadores: 'Concluídas' existe e 'Em viagem' inclui os atrasados", () => {
  const ctx = contexto();
  const linhas = ["em-viagem","atrasado","atrasado","aguardando","finalizado","finalizado","indisponivel","sem-sinal"].map(status=>({status}));
  const html = ctx.frotaKpisHTML(linhas);
  const valor = rotulo => Number(new RegExp("<b>(\\d+)</b><span>"+rotulo+"</span>").exec(html)?.[1]);
  assert.equal(valor("Frota cadastrada"), 8);
  assert.equal(valor("Em viagem"), 3);
  assert.equal(valor("Atrasados"), 2);
  assert.equal(valor("Concluídas"), 2);
  assert.equal(valor("Aguardando"), 1);
});

test("CMD005-E status: concluída só pela simulação é rotulada como simulação", () => {
  const ctx = contexto();
  const veic = [{ id:"v1", situacao:"Ativo", prefixo:"001", motoristaId:"m1" }, { id:"v2", situacao:"Ativo", prefixo:"002", motoristaId:"m1" }];
  const simulada = filaDoDia(ctx, 1)[0];
  const registrada = { ...filaDoDia(ctx, 1)[0], veiculoId:"v2", paradas: filaDoDia(ctx,1)[0].paradas.map(p=>({...p, real:p.previsto})) };
  simulada.veiculoId = "v1";
  const sim = { v1:{ status:"finalizado", atrasoMin:0 } };
  const linhas = ctx.montarLinhasFrota(veic, [simulada, registrada], [], sim, ctx.T.today());
  const l1 = linhas.find(l=>l.veiculo.id==="v1"), l2 = linhas.find(l=>l.veiculo.id==="v2");
  assert.equal(l1.status, "finalizado"); assert.equal(l1.origemStatus, "simulacao");
  assert.equal(ctx.rotuloStatusFrota(l1), "Concluída · simulação");
  assert.equal(l2.status, "finalizado"); assert.equal(l2.origemStatus, "registro");
  assert.equal(ctx.rotuloStatusFrota(l2), "Viagem concluída");
});

test("CMD005-E perfil do painel TV: conta 'tv' nunca vira Administrador nem abre telas de gestão", () => {
  const gps = ler("cloudflare/gps-real.js");
  assert.match(gps, /tv:"Painel TV"/);
  assert.doesNotMatch(gps, /tv:"Administrador"/);
  assert.doesNotMatch(gps, /\|\| "Administrador"/);
  const ctx = contexto();
  for(const [pagina, perfis] of Object.entries(ctx.PAGE_ROLES))
    assert.ok(!perfis.includes("Painel TV"), "Painel TV não abre "+pagina);
});

test("CMD005-E painel TV: indicadores em bloco, fila sem rolagem horizontal, tela cheia única, Ocorrências na barra", () => {
  const html = ler("painel-tv.html");
  assert.match(html, /\.tv-kpis \.k-card b\{display:block/);
  assert.match(html, /\.tv-board\{[^}]*overflow-x:hidden/);
  assert.match(html, /grid-template-columns:2\.1em minmax\(0,1\.45fr\) repeat\(3,minmax\(0,\.72fr\)\) minmax\(0,1\.3fr\)/);
  assert.doesNotMatch(html, /\.fsBtn\{position:fixed/);
  assert.equal((html.match(/id="fsBtn"/g)||[]).length, 1);
  assert.match(html, /\.tv-map \.coop-mapa-aviso,\.tv-map \.coop-mapa-btn-cheia\{display:none\}/);
  assert.match(html, /<div data-ocorrencias-local/);
  assert.doesNotMatch(html, /SEM autenticação/);
  assert.match(html, /aria-label="Relógio real"/);
  // o patch do Worker (cloudflare/prepare.mjs) continua encontrando a âncora
  assert.ok(html.includes('mapa = Mapa.criar("mapaContainer", (rota.paradas||[]).sort((a,b)=>a.ordem-b.ordem), rota.tracado);'));
  assert.ok(html.includes('<script src="mapa.js"></script>'));
});

test("CMD005-E mapa: camadas do Leaflet isoladas abaixo do cabeçalho fixo; Ocorrências abaixo do mapa", () => {
  const css = ler("styles.css");
  assert.match(css, /\.leaflet-container:not\(\.coop-mapa-cheio\)\{isolation:isolate;z-index:0\}/);
  assert.match(css, /\.coop-ocorrencias\.em-linha\{position:relative/);
  for(const f of ["operacao.html","presidente.html","proprietario.html"])
    assert.match(ler(f), /data-ocorrencias-local/, f);
  assert.match(ler("ocorrencias-ui.js"), /querySelector\("\[data-ocorrencias-local\]"\)/);
});
