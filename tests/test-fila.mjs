// Testa FILA.build (db.js) tal como roda no navegador: idempotência e
// mesclagem por veiculoId, preservando check-ins/penalidades/status já
// gravados quando a fila é reconstruída em cima de uma fila existente
// (CMD002 seção 03 — corrige o risco documentado no CMD001-B de build()
// sobrescrever tudo a cada reload).
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBrowserScript } from "./load-browser-script.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(here, "..", "db.js");

function criarLocalStorage(){
  const store = new Map();
  return {
    getItem(k){ return store.has(k) ? store.get(k) : null; },
    setItem(k,v){ store.set(k, String(v)); },
    removeItem(k){ store.delete(k); },
    clear(){ store.clear(); },
  };
}

const ROTA = {
  id: "r1",
  paradas: [
    { id:"p1", nome:"Origem", ordem:1 },
    { id:"p2", nome:"Fiscal B", ordem:2 },
    { id:"p3", nome:"Destino", ordem:3 },
  ],
};

async function novoContexto(){
  const COOP = {
    COL: "teste_",
    ROTA_PADRAO: "r1",
    PRIMEIRA_SAIDA: "06:00",
    INTERVALO_MIN: 10,
    INTERVALO_PARADA_MIN: 5,
  };
  const ctx = loadBrowserScript(dbPath, { COOP, localStorage: criarLocalStorage() });
  await ctx.DB.put("rotas", ROTA);
  await ctx.DB.put("veiculos", { id:"v1", situacao:"Ativo", escalaDias:[0,1,2,3,4,5,6], ordemBase:1 });
  await ctx.DB.put("veiculos", { id:"v2", situacao:"Ativo", escalaDias:[0,1,2,3,4,5,6], ordemBase:2 });
  return ctx;
}

test("FILA.build: 1ª chamada cria a fila do dia com posições sequenciais", async () => {
  const { FILA } = await novoContexto();
  const fila = await FILA.build("2026-12-09", "r1");
  assert.equal(fila.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(fila.map(f=>f.filaPosicao).sort())), [1,2]);
});

test("FILA.build: chamar de novo no mesmo dia NÃO apaga check-in real já gravado", async () => {
  const { FILA } = await novoContexto();
  let fila = await FILA.build("2026-12-09", "r1");
  const row = fila.find(f=>f.veiculoId==="v1");
  row.paradas[0].real = "06:03";
  row.status = "em-viagem";
  await FILA.saveRow("2026-12-09", row);

  // simula reabrir a tela / clicar "carregar" de novo
  fila = await FILA.build("2026-12-09", "r1");
  const depois = fila.find(f=>f.veiculoId==="v1");
  assert.equal(depois.paradas[0].real, "06:03");
  assert.equal(depois.status, "em-viagem");
});

test("FILA.build: preserva filaPosicao mesmo após penalidade reordenar a fila", async () => {
  const { FILA } = await novoContexto();
  await FILA.build("2026-12-09", "r1");
  await FILA.aplicarPenalidade("2026-12-09", "v1", 1); // v1 cai da posição 1 pra 2

  let fila = await FILA.build("2026-12-09", "r1"); // reabre a tela
  const v1 = fila.find(f=>f.veiculoId==="v1");
  const v2 = fila.find(f=>f.veiculoId==="v2");
  assert.equal(v1.filaPosicao, 2);
  assert.equal(v2.filaPosicao, 1);
});

test("FILA.build: veículo novo na escala entra ao final, sem perturbar quem já estava", async () => {
  const { DB, FILA } = await novoContexto();
  let fila = await FILA.build("2026-12-09", "r1");
  fila.find(f=>f.veiculoId==="v1").paradas[1].real = "06:12";
  await FILA.saveRow("2026-12-09", fila.find(f=>f.veiculoId==="v1"));

  await DB.put("veiculos", { id:"v3", situacao:"Ativo", escalaDias:[0,1,2,3,4,5,6], ordemBase:3 });
  fila = await FILA.build("2026-12-09", "r1");

  assert.equal(fila.length, 3);
  assert.equal(fila.find(f=>f.veiculoId==="v1").paradas[1].real, "06:12");
  assert.equal(fila.find(f=>f.veiculoId==="v3").filaPosicao, 3);
});

test("FILA.build: viagem finalizada (todas as paradas com real) permanece intacta em novas chamadas", async () => {
  const { FILA } = await novoContexto();
  let fila = await FILA.build("2026-12-09", "r1");
  const row = fila.find(f=>f.veiculoId==="v2");
  row.paradas.forEach(p => p.real = p.previsto);
  row.status = "finalizado";
  await FILA.saveRow("2026-12-09", row);

  fila = await FILA.build("2026-12-09", "r1");
  const depois = fila.find(f=>f.veiculoId==="v2");
  assert.equal(depois.status, "finalizado");
  assert.ok(depois.paradas.every(p => p.real));
});

test("FILA.reconstruirDoZero: apaga check-ins — ação explícita e destrutiva, diferente de build()", async () => {
  const { FILA } = await novoContexto();
  let fila = await FILA.build("2026-12-09", "r1");
  const row = fila.find(f=>f.veiculoId==="v1");
  row.paradas[0].real = "06:03";
  await FILA.saveRow("2026-12-09", row);

  fila = await FILA.reconstruirDoZero("2026-12-09", "r1");
  assert.equal(fila.find(f=>f.veiculoId==="v1").paradas[0].real, "");
});

test("FILA.build: ignora veículo inativo mesmo que já tivesse fila anterior", async () => {
  const { DB, FILA } = await novoContexto();
  await FILA.build("2026-12-09", "r1");
  const v1 = await DB.get("veiculos", "v1");
  v1.situacao = "Inativo";
  await DB.put("veiculos", v1);

  const fila = await FILA.build("2026-12-09", "r1");
  assert.equal(fila.find(f=>f.veiculoId==="v1"), undefined);
  assert.equal(fila.length, 1);
});
