// Testa seedIfEmpty/SEED_VERSION (db.js) — CMD003 seção 01: corrige o bug
// relatado na homologação em que a publicação continuava mostrando a base
// antiga (3 veículos/2 motoristas/2 proprietários) porque o flag "seeded"
// nunca expirava, mesmo depois do CMD002 trocar o cenário para 30 veículos.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBrowserScript } from "./load-browser-script.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(here, "..", "db.js");

// O próprio objeto retornado guarda os dados como propriedades enumeráveis
// (iguais às chaves gravadas), e os métodos como não-enumeráveis — assim
// Object.keys(localStorage) enumera só os dados, igual ao localStorage real
// do navegador (que expõe os índices como propriedades enumeráveis). A
// migração/reinício dependem disso pra encontrar o que já existe; um mock
// baseado em Map (sem essa propriedade) deixaria esse código em silêncio,
// sem nunca de fato limpar nada.
function criarLocalStorage(dados = {}){
  const store = {};
  Object.defineProperties(store, {
    getItem:    { value(k){ return Object.prototype.hasOwnProperty.call(store,k) ? store[k] : null; } },
    setItem:    { value(k,v){ store[k] = String(v); } },
    removeItem: { value(k){ delete store[k]; } },
    clear:      { value(){ for(const k of Object.keys(store)) delete store[k]; } },
  });
  for(const [k,v] of Object.entries(dados)) store[k] = String(v);
  return store;
}

function novoContexto(localStorage, overrides = {}){
  const COOP = { COL:"teste_", ROTA:"Candeias (BA) → Madre de Deus (BA)", ROTA_PADRAO:"rota_candeias_madre", USE_FIRESTORE:false, ...overrides };
  return loadBrowserScript(dbPath, { COOP, localStorage });
}

test("seedIfEmpty: primeira visita (localStorage vazio) semeia 30 veículos", async () => {
  const ls = criarLocalStorage();
  const ctx = novoContexto(ls);
  await ctx.seedIfEmpty();
  const veiculos = await ctx.DB.all("veiculos");
  assert.equal(veiculos.length, 30);
  assert.equal(ls.getItem("teste_seeded"), "1");
  assert.ok(Number(ls.getItem("teste_seedVersion")) >= 2);
});

test("seedIfEmpty: já semeado na versão atual não mexe nos dados (idempotente)", async () => {
  const ls = criarLocalStorage();
  const ctx = novoContexto(ls);
  await ctx.seedIfEmpty();
  await ctx.DB.put("veiculos", { id:"v1", prefixo:"999-EDITADO" });

  await ctx.seedIfEmpty(); // reabrir a página de novo
  const v1 = await ctx.DB.get("veiculos", "v1");
  assert.equal(v1.prefixo, "999-EDITADO");
  const veiculos = await ctx.DB.all("veiculos");
  assert.equal(veiculos.length, 30);
});

test("seedIfEmpty: base antiga (seeded=1, sem seedVersion, só 3 veículos) é migrada para 30", async () => {
  const ls = criarLocalStorage({
    teste_seeded: "1",
    teste_veiculos: JSON.stringify([{id:"v1"},{id:"v2"},{id:"v3"}]),
    teste_pessoas: JSON.stringify([{id:"mot1",tipo:"Motorista"},{id:"prop1",tipo:"Proprietário"}]),
  });
  const ctx = novoContexto(ls);
  await ctx.seedIfEmpty();
  const veiculos = await ctx.DB.all("veiculos");
  assert.equal(veiculos.length, 30);
  assert.ok(Number(ls.getItem("teste_seedVersion")) >= 2);
});

test("seedIfEmpty: migração nunca toca em dado de outra cooperativa (outro prefixo)", async () => {
  const ls = criarLocalStorage({
    teste_seeded: "1",
    teste_veiculos: JSON.stringify([{id:"v1"}]),
    outra_coop_veiculos: JSON.stringify([{id:"x1"}]),
    outra_coop_seeded: "1",
    outra_coop_seedVersion: "2",
  });
  const ctx = novoContexto(ls);
  await ctx.seedIfEmpty();
  assert.deepEqual(JSON.parse(ls.getItem("outra_coop_veiculos")), [{id:"x1"}]);
  assert.equal(ls.getItem("outra_coop_seeded"), "1");
});

test("seedIfEmpty: com Firestore ativado, só marca a flag/versão, nunca semeia localStorage", async () => {
  const ls = criarLocalStorage();
  const ctx = novoContexto(ls, { USE_FIRESTORE:true });
  await ctx.seedIfEmpty();
  assert.equal(ls.getItem("teste_seeded"), "1");
  assert.ok(Number(ls.getItem("teste_seedVersion")) >= 2);
  assert.equal(ls.getItem("teste_veiculos"), null);
});

test("reiniciarDemonstracao: limpa tudo sob o prefixo e semeia de novo os 30 veículos", async () => {
  const ls = criarLocalStorage();
  const ctx = novoContexto(ls);
  await ctx.seedIfEmpty();
  await ctx.DB.put("veiculos", { id:"v1", prefixo:"EDITADO" });

  await ctx.reiniciarDemonstracao();
  const v1 = await ctx.DB.get("veiculos", "v1");
  assert.notEqual(v1.prefixo, "EDITADO");
  const veiculos = await ctx.DB.all("veiculos");
  assert.equal(veiculos.length, 30);
});
