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

test("calcular: 1 minuto acima da tolerância aplica 10 posições (regra padrão CMD002: 10 posições/min)", () => {
  const { Penalidades } = novoContexto();
  const r = Penalidades.calcular(4); // excedente = floor(4-3) = 1
  assert.equal(r.aplicavel, true);
  assert.equal(r.posicoes, 10);
  assert.equal(r.excedente, 1);
});

test("calcular: atraso fracionário usa floor do excedente por padrão", () => {
  const { Penalidades } = novoContexto();
  const r = Penalidades.calcular(4.9); // excedente = floor(4.9-3) = floor(1.9) = 1
  assert.equal(r.posicoes, 10);
});

test("calcular: arredondamento 'ceil' já penaliza o minuto em curso", () => {
  const { Penalidades } = novoContexto({ getConfig: () => ({ PENALIDADE_ARREDONDAMENTO: "ceil" }) });
  const r = Penalidades.calcular(3.1); // excedente = ceil(0.1) = 1
  assert.equal(r.posicoes, 10);
});

test("calcular: sem teto informado, usa 999 como teto técnico (nunca sem limite)", () => {
  const { Penalidades } = novoContexto();
  const r = Penalidades.calcular(1000); // excedente gigante, sem teto explícito
  assert.equal(r.posicoes, 999);
  assert.equal(r.filaInsuficiente, true);
});

test("calcular: teto é sempre o tamanho real da fila (passado por quem chama), não um número fixo", () => {
  const { Penalidades } = novoContexto();
  const r = Penalidades.calcular(100, undefined, 2); // teto=2 (fila de 3 veículos, por ex.)
  assert.equal(r.posicoes, 2);
  assert.equal(r.filaInsuficiente, true);
});

test("calcular: trecho B→C nunca penaliza por tempo (CMD002 seção 04)", () => {
  const { Penalidades } = novoContexto();
  const r = Penalidades.calcular(50, "B-C", 9);
  assert.equal(r.aplicavel, false);
  assert.equal(r.posicoes, 0);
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
  assert.equal(r.posicoes, 10);
});

test("calcular: atraso negativo nunca aplica penalidade", () => {
  const { Penalidades } = novoContexto();
  const r = Penalidades.calcular(-50);
  assert.equal(r.aplicavel, false);
  assert.equal(r.posicoes, 0);
});

// ---- aplicarSeNecessario / jaPenalizado: precisam de DB e FILA (mock em memória) ----
function novoContextoComDB({ tamanhoFila = 20, veiculosSemSinal = [] } = {}) {
  const penalidadesSalvas = [];
  const revisoesSalvas = [];
  const filaPenalizada = [];
  const COOP = { TOLERANCIA_MIN: 3 };
  const DB = {
    uid: () => "id_" + (penalidadesSalvas.length + revisoesSalvas.length + 1),
    async all(col) { return col === "penalidades" ? penalidadesSalvas : []; },
    async put(col, obj) {
      if (col === "penalidades") penalidadesSalvas.push(obj);
      if (col === "revisoes") revisoesSalvas.push(obj);
      return obj;
    },
  };
  const FILA = {
    async get() { return new Array(tamanhoFila).fill(0).map((_, i) => ({ veiculoId: "v" + i })); },
    async aplicarPenalidade(dateStr, veiculoId, posicoes) {
      filaPenalizada.push({ dateStr, veiculoId, posicoes });
    },
  };
  const ctx = loadBrowserScript(penalidadesPath, { COOP, DB, FILA });
  return { ctx, penalidadesSalvas, revisoesSalvas, filaPenalizada };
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
  const r2 = await ctx.Penalidades.aplicarSeNecessario({ ...args, origem: "telemetria-automatica", sinal: "atualizada" });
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

test("aplicarSeNecessario: teto real vem do tamanho da fila do dia, não de um número fixo de veículos", async () => {
  const { ctx, filaPenalizada } = novoContextoComDB({ tamanhoFila: 4 }); // teto = 3
  const r = await ctx.Penalidades.aplicarSeNecessario({
    dateStr: "2026-12-09", veiculoId: "v1", paradaId: "p2", atrasoMin: 100, origem: "manual",
  });
  assert.equal(r.posicoes, 3);
  assert.equal(filaPenalizada[0].posicoes, 3);
});

test("aplicarSeNecessario: sinal degradado em detecção automática gera revisão, não penalidade (CMD002 seção 04)", async () => {
  const { ctx, penalidadesSalvas, revisoesSalvas, filaPenalizada } = novoContextoComDB();
  const r = await ctx.Penalidades.aplicarSeNecessario({
    dateStr: "2026-12-09", veiculoId: "v1", paradaId: "p2", atrasoMin: 10,
    origem: "telemetria-automatica", sinal: "sem-sinal",
  });
  assert.equal(r, null);
  assert.equal(penalidadesSalvas.length, 0);
  assert.equal(filaPenalizada.length, 0);
  assert.equal(revisoesSalvas.length, 1);
  assert.equal(revisoesSalvas[0].status, "pendente");
});

test("aplicarSeNecessario: sinal 'atualizada' em detecção automática aplica normalmente", async () => {
  const { ctx, penalidadesSalvas } = novoContextoComDB();
  const r = await ctx.Penalidades.aplicarSeNecessario({
    dateStr: "2026-12-09", veiculoId: "v1", paradaId: "p2", atrasoMin: 10,
    origem: "telemetria-automatica", sinal: "atualizada",
  });
  assert.ok(r);
  assert.equal(penalidadesSalvas.length, 1);
});

test("aplicarSeNecessario: origem manual nunca é desviada para revisão, mesmo sem sinal informado", async () => {
  const { ctx, penalidadesSalvas, revisoesSalvas } = novoContextoComDB();
  const r = await ctx.Penalidades.aplicarSeNecessario({
    dateStr: "2026-12-09", veiculoId: "v1", paradaId: "p2", atrasoMin: 10, origem: "manual",
  });
  assert.ok(r);
  assert.equal(penalidadesSalvas.length, 1);
  assert.equal(revisoesSalvas.length, 0);
});

test("jaPenalizado: distingue por data + veículo + parada", async () => {
  const { ctx } = novoContextoComDB();
  await ctx.Penalidades.aplicarSeNecessario({ dateStr: "2026-12-09", veiculoId: "v1", paradaId: "p2", atrasoMin: 10 });
  assert.equal(await ctx.Penalidades.jaPenalizado("2026-12-09", "v1", "p2"), true);
  assert.equal(await ctx.Penalidades.jaPenalizado("2026-12-09", "v1", "p3"), false);
  assert.equal(await ctx.Penalidades.jaPenalizado("2026-12-10", "v1", "p2"), false);
  assert.equal(await ctx.Penalidades.jaPenalizado("2026-12-09", "v2", "p2"), false);
});
