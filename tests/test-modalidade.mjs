// Testa modalidade.js (CMD002 seção 12): troca de modalidade operacional
// nunca reconstrói/sobrescreve a fila, e liberarSaida() é idempotente —
// não duplica efeito em clique duplo/concorrência, e preserva penalidades
// e histórico já gravados na fila.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { loadBrowserScript } from "./load-browser-script.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(here, "..", "db.js");
const modalidadePath = path.join(here, "..", "modalidade.js");

function criarLocalStorage(){
  const store = new Map();
  return {
    getItem(k){ return store.has(k) ? store.get(k) : null; },
    setItem(k,v){ store.set(k, String(v)); },
    removeItem(k){ store.delete(k); },
    clear(){ store.clear(); },
  };
}

const ROTA = { id:"r1", paradas:[{id:"p1",nome:"Origem",ordem:1},{id:"p2",nome:"Destino",ordem:2}] };

async function novoContexto(){
  const COOP = { COL:"teste_", ROTA_PADRAO:"r1", PRIMEIRA_SAIDA:"06:00", INTERVALO_MIN:10, INTERVALO_PARADA_MIN:5 };
  const ls = criarLocalStorage();
  const dbCtx = loadBrowserScript(dbPath, { COOP, localStorage: ls });
  await dbCtx.DB.put("rotas", ROTA);
  await dbCtx.DB.put("veiculos", { id:"v1", situacao:"Ativo", escalaDias:[0,1,2,3,4,5,6], ordemBase:1 });
  await dbCtx.DB.put("veiculos", { id:"v2", situacao:"Ativo", escalaDias:[0,1,2,3,4,5,6], ordemBase:2 });
  await dbCtx.FILA.build("2026-12-09", "r1");
  // modalidade.js espera DB/FILA/T já no escopo global — reaproveita o
  // mesmo contexto do db.js em vez de recriar um mock de storage separado.
  const code = fs.readFileSync(modalidadePath, "utf8");
  vm.runInContext(code, dbCtx, { filename: modalidadePath });
  return dbCtx;
}

test("Modalidade.set: trocar modalidade do dia não altera a fila", async () => {
  const ctx = await novoContexto();
  const antes = await ctx.FILA.get("2026-12-09");
  await ctx.Modalidade.set("2026-12-09", "Alta demanda");
  const depois = await ctx.FILA.get("2026-12-09");
  assert.deepEqual(depois, antes);
  assert.equal(await ctx.Modalidade.get("2026-12-09"), "Alta demanda");
});

test("Modalidade.get: sem registro, modalidade padrão é 'Normal'", async () => {
  const ctx = await novoContexto();
  assert.equal(await ctx.Modalidade.get("2026-12-09"), "Normal");
});

test("Modalidade.set: rejeita valor fora de OPCOES", async () => {
  const ctx = await novoContexto();
  await assert.rejects(() => ctx.Modalidade.set("2026-12-09", "Turbo"));
});

test("Modalidade.liberarSaida: marca paradas[0].real e registra liberação", async () => {
  const ctx = await novoContexto();
  const r = await ctx.Modalidade.liberarSaida("2026-12-09", "v1", { motivo:"Lotação atingida" });
  assert.ok(r.ok);
  const fila = await ctx.FILA.get("2026-12-09");
  assert.ok(fila.find(f=>f.veiculoId==="v1").paradas[0].real);
});

test("Modalidade.liberarSaida: idempotente — clique duplo não sobrescreve nem duplica registro", async () => {
  const ctx = await novoContexto();
  const r1 = await ctx.Modalidade.liberarSaida("2026-12-09", "v1", {});
  const r2 = await ctx.Modalidade.liberarSaida("2026-12-09", "v1", {});
  assert.ok(r1.ok);
  assert.equal(r2.ok, false);
  assert.equal(r2.jaLiberado, true);
  const liberacoes = await ctx.DB.all("liberacoes");
  assert.equal(liberacoes.filter(l=>l.veiculoId==="v1").length, 1);
});

test("Modalidade.liberarSaida: forcar:true permite corrigir o horário manualmente", async () => {
  const ctx = await novoContexto();
  await ctx.Modalidade.liberarSaida("2026-12-09", "v1", {});
  const r = await ctx.Modalidade.liberarSaida("2026-12-09", "v1", { forcar:true });
  assert.ok(r.ok);
});

test("Modalidade.liberarSaida: preserva penalidade/posição já aplicada ao veículo", async () => {
  const ctx = await novoContexto();
  await ctx.FILA.aplicarPenalidade("2026-12-09", "v1", 1); // v1 desce pra posição 2
  await ctx.Modalidade.liberarSaida("2026-12-09", "v2", {});
  const fila = await ctx.FILA.get("2026-12-09");
  assert.equal(fila.find(f=>f.veiculoId==="v1").filaPosicao, 2);
});

test("Modalidade.liberarSaida: veículo fora da fila do dia retorna erro, sem lançar exceção", async () => {
  const ctx = await novoContexto();
  const r = await ctx.Modalidade.liberarSaida("2026-12-09", "vX", {});
  assert.equal(r.ok, false);
  assert.ok(r.erro);
});

test("Modalidade.indicadores: conta viagens realizadas e liberações manuais do dia", async () => {
  const ctx = await novoContexto();
  await ctx.Modalidade.liberarSaida("2026-12-09", "v1", { ocupacao: 10 });
  await ctx.Modalidade.liberarSaida("2026-12-09", "v2", { ocupacao: 8 });
  const ind = await ctx.Modalidade.indicadores("2026-12-09");
  assert.equal(ind.viagensRealizadas, 2);
  assert.equal(ind.liberacoesManuais, 2);
  assert.equal(ind.ocupacaoMedia, 9);
});
