// Testa o motor de penalidades (penalidades.js) EXATAMENTE como ele roda no
// navegador: carregado via vm dentro de um "window" simulado, não
// reimplementado aqui.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBrowserScript } from "./load-browser-script.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const penalidadesPath = path.join(here, "..", "penalidades.js");

function novoContexto(overrides = {}) {
  const COOP = { TOLERANCIA_MIN: 3, ...overrides.COOP };
  const ctx = loadBrowserScript(penalidadesPath, { COOP, getConfig: overrides.getConfig });
  return ctx;
}

test("calcular: atraso dentro da tolerância não é aplicável", () => {
  const { Penalidades } = novoContexto();
  const r = Penalidades.calcular(2); // tolerância padrão = 3min
  assert.equal(r.aplicavel, false);
  assert.equal(r.posicoes, 0);
});

test("calcular: atraso igual à tolerância não é aplicável (fronteira)", () => {
  const { Penalidades } = novoContexto();
  const r = Penalidades.calcular(3);
  assert.equal(r.aplicavel, false);
});

test("calcular: 1 minuto acima da tolerância aplica 1 posição (regra padrão 1 posição/min)", () => {
  const { Penalidades } = novoContexto();
  const r = Penalidades.calcular(4); // excedente = floor(4-3) = 1
  assert.equal(r.aplicavel, true);
  assert.equal(r.posicoes, 1);
  assert.equal(r.excedente, 1);
});

test("calcular: atraso fracionário usa floor do excedente", () => {
  const { Penalidades } = novoContexto();
  const r = Penalidades.calcular(4.9); // excedente = floor(4.9-3) = floor(1.9) = 1
  assert.equal(r.posicoes, 1);
});

test("calcular: respeita o teto maxPosicoes mesmo com atraso enorme", () => {
  const { Penalidades } = novoContexto();
  const r = Penalidades.calcular(1000); // excedente gigante, mas teto é 9
  assert.equal(r.posicoes, 9);
});

test("calcular: taxa configurável (porMinutoAtraso) multiplica o excedente", () => {
  const { Penalidades } = novoContexto({ getConfig: () => ({ PENALIDADE_POR_MIN: 2 }) });
  const r = Penalidades.calcular(5); // excedente=2, taxa=2 -> 4 posições
  assert.equal(r.posicoes, 4);
});

test("calcular: tolerância configurável sobrepõe COOP.TOLERANCIA_MIN", () => {
  const { Penalidades } = novoContexto({ getConfig: () => ({ TOLERANCIA_MIN: 0 }) });
  const r = Penalidades.calcular(1); // sem tolerância, 1min já excede
  assert.equal(r.aplicavel, true);
  assert.equal(r.posicoes, 1);
});

test("calcular: maxPosicoes configurável reduz o teto", () => {
  const { Penalidades } = novoContexto({ getConfig: () => ({ PENALIDADE_MAX_POSICOES: 2 }) });
  const r = Penalidades.calcular(100);
  assert.equal(r.posicoes, 2);
});

test("calcular: atraso negativo nunca aplica penalidade", () => {
  const { Penalidades } = novoContexto();
  const r = Penalidades.calcular(-50);
  assert.equal(r.aplicavel, false);
  assert.equal(r.posicoes, 0);
});

// ---- aplicarSeNecessario / jaPenalizado: precisam de DB e FILA (mock em memória) ----
function novoContextoComDB() {
  const penalidadesSalvas = [];
  const filaPenalizada = [];
  const COOP = { TOLERANCIA_MIN: 3 };
  const DB = {
    uid: () => "id_" + (penalidadesSalvas.length + 1),
    async all(col) { return col === "penalidades" ? penalidadesSalvas : []; },
    async put(col, obj) { if (col === "penalidades") penalidadesSalvas.push(obj); return obj; },
  };
  const FILA = {
    async aplicarPenalidade(dateStr, veiculoId, posicoes) {
      filaPenalizada.push({ dateStr, veiculoId, posicoes });
    },
  };
  const ctx = loadBrowserScript(penalidadesPath, { COOP, DB, FILA });
  return { ctx, penalidadesSalvas, filaPenalizada };
}

test("aplicarSeNecessario: aplica e registra penalidade, e reindexa a fila", async () => {
  const { ctx, penalidadesSalvas, filaPenalizada } = novoContextoComDB();
  const r = await ctx.Penalidades.aplicarSeNecessario({
    dateStr: "2026-12-09", veiculoId: "v1", paradaId: "p2", atrasoMin: 10, origem: "manual",
  });
  assert.ok(r);
  assert.equal(penalidadesSalvas.length, 1);
  assert.equal(filaPenalizada.length, 1);
  assert.equal(filaPenalizada[0].posicoes, r.posicoes);
});

test("aplicarSeNecessario: não aplica duas vezes o mesmo atraso (fiscal manual + telemetria automática)", async () => {
  const { ctx, penalidadesSalvas, filaPenalizada } = novoContextoComDB();
  const args = { dateStr: "2026-12-09", veiculoId: "v1", paradaId: "p2", atrasoMin: 10 };
  const r1 = await ctx.Penalidades.aplicarSeNecessario({ ...args, origem: "manual" });
  const r2 = await ctx.Penalidades.aplicarSeNecessario({ ...args, origem: "telemetria-automatica" });
  assert.ok(r1);
  assert.equal(r2, null);
  assert.equal(penalidadesSalvas.length, 1);
  assert.equal(filaPenalizada.length, 1);
});

test("aplicarSeNecessario: não aplica (nem registra) quando o atraso está dentro da tolerância", async () => {
  const { ctx, penalidadesSalvas, filaPenalizada } = novoContextoComDB();
  const r = await ctx.Penalidades.aplicarSeNecessario({
    dateStr: "2026-12-09", veiculoId: "v1", paradaId: "p2", atrasoMin: 1,
  });
  assert.equal(r, null);
  assert.equal(penalidadesSalvas.length, 0);
  assert.equal(filaPenalizada.length, 0);
});

test("jaPenalizado: distingue por data + veículo + parada", async () => {
  const { ctx } = novoContextoComDB();
  await ctx.Penalidades.aplicarSeNecessario({ dateStr: "2026-12-09", veiculoId: "v1", paradaId: "p2", atrasoMin: 10 });
  assert.equal(await ctx.Penalidades.jaPenalizado("2026-12-09", "v1", "p2"), true);
  assert.equal(await ctx.Penalidades.jaPenalizado("2026-12-09", "v1", "p3"), false);
  assert.equal(await ctx.Penalidades.jaPenalizado("2026-12-10", "v1", "p2"), false);
  assert.equal(await ctx.Penalidades.jaPenalizado("2026-12-09", "v2", "p2"), false);
});
