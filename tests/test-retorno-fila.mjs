// CMD003 seção 03 — "ao concluir uma viagem, permitir retorno organizado à
// fila correspondente, respeitando escala, disponibilidade, descanso e
// penalidades". Testa window.FILA.retornarAFila (db.js). Escopo assumido:
// múltiplas viagens por dia no MESMO sentido já operado — não é a operação
// nos dois sentidos (ida/volta como trechos distintos), que fica fora desta
// entrega (ver RELATORIO_CMD_INTERLIGA_COOP_004.md).
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBrowserScript } from "./load-browser-script.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(here, "..", "db.js");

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

async function novoContexto(){
  const COOP = { COL:"teste_", ROTA:"Candeias (BA) → Madre de Deus (BA)", ROTA_PADRAO:"rota_candeias_madre", USE_FIRESTORE:false,
    INTERVALO_MIN:10, PRIMEIRA_SAIDA:"05:00", INTERVALO_PARADA_MIN:5 };
  const ctx = loadBrowserScript(dbPath, { COOP, localStorage: criarLocalStorage() });
  await ctx.seedIfEmpty();
  return ctx;
}

async function finalizarViagem(ctx, dateStr, veiculoId){
  let arr = await ctx.FILA.get(dateStr);
  const row = arr.find(f=>f.veiculoId===veiculoId);
  row.paradas = row.paradas.map(p=>({...p, real: p.previsto}));
  await ctx.FILA.saveRow(dateStr, row);
  return row;
}

test("retornarAFila: recusa viagem ainda não concluída", async () => {
  const ctx = await novoContexto();
  const date = "2026-12-09";
  await ctx.FILA.build(date, "rota_candeias_madre");
  await assert.rejects(() => ctx.FILA.retornarAFila(date, "v1"), /ainda não foi concluída/);
});

test("retornarAFila: viagem concluída + descanso cumprido -> nova viagem no fim da fila", async () => {
  const ctx = await novoContexto();
  const date = "2026-12-09";
  const fila = await ctx.FILA.build(date, "rota_candeias_madre");
  const maiorPosicaoAntes = Math.max(...fila.map(f=>f.filaPosicao));
  await finalizarViagem(ctx, date, "v1");

  const atualizado = await ctx.FILA.retornarAFila(date, "v1", { nowMin: 24*60 }); // bem depois, ignora descanso
  assert.equal(atualizado.viagemNum, 2);
  assert.equal(atualizado.filaPosicao, maiorPosicaoAntes+1);
  assert.equal(atualizado.paradas.every(p=>!p.real), true);
  assert.equal(atualizado.historicoViagens.length, 1);
  assert.equal(atualizado.historicoViagens[0].viagemNum, 1);
});

test("retornarAFila: recusa antes do descanso mínimo", async () => {
  const ctx = await novoContexto();
  const date = "2026-12-09";
  await ctx.FILA.build(date, "rota_candeias_madre");
  const row = await finalizarViagem(ctx, date, "v1");
  const chegada = ctx.T.toMin(row.paradas[row.paradas.length-1].real);
  await assert.rejects(
    () => ctx.FILA.retornarAFila(date, "v1", { nowMin: chegada+1 }), // COOP.INTERVALO_MIN=10
    /Descanso mínimo/
  );
});

test("retornarAFila: recusa veículo fora de escala/disponibilidade (Suspenso)", async () => {
  const ctx = await novoContexto();
  const date = "2026-12-09";
  await ctx.FILA.build(date, "rota_candeias_madre");
  await finalizarViagem(ctx, date, "v1");
  const v1 = await ctx.DB.get("veiculos", "v1");
  v1.situacao = "Suspenso";
  await ctx.DB.put("veiculos", v1);
  await assert.rejects(() => ctx.FILA.retornarAFila(date, "v1", { nowMin: 24*60 }), /fora de escala/);
});

test("retornarAFila: preserva penalidade/posição relativa dos outros veículos", async () => {
  const ctx = await novoContexto();
  const date = "2026-12-09";
  await ctx.FILA.build(date, "rota_candeias_madre");
  await ctx.FILA.aplicarPenalidade(date, "v1", 2); // v1 desce 2 posições
  const antesV2 = (await ctx.FILA.get(date)).find(f=>f.veiculoId==="v2").filaPosicao;
  await finalizarViagem(ctx, date, "v1");
  await ctx.FILA.retornarAFila(date, "v1", { nowMin: 24*60 });
  const depoisV2 = (await ctx.FILA.get(date)).find(f=>f.veiculoId==="v2").filaPosicao;
  assert.equal(depoisV2, antesV2); // v2 não foi afetado pelo retorno de v1
});

test("build() depois de um retorno à fila preserva viagemNum e historicoViagens", async () => {
  const ctx = await novoContexto();
  const date = "2026-12-09";
  await ctx.FILA.build(date, "rota_candeias_madre");
  await finalizarViagem(ctx, date, "v1");
  await ctx.FILA.retornarAFila(date, "v1", { nowMin: 24*60 });
  const refeita = await ctx.FILA.build(date, "rota_candeias_madre");
  const v1 = refeita.find(f=>f.veiculoId==="v1");
  assert.equal(v1.viagemNum, 2);
  assert.equal(v1.historicoViagens.length, 1);
});

test("bug encontrado ao vivo: build() não deve sobrescrever o previsto da 2ª viagem de volta pro da 1ª", async () => {
  const ctx = await novoContexto();
  const date = "2026-12-09";
  await ctx.FILA.build(date, "rota_candeias_madre");
  await finalizarViagem(ctx, date, "v1");
  const comRetorno = await ctx.FILA.retornarAFila(date, "v1", { nowMin: 24*60 }); // 00:00 do dia seguinte
  const previstoEsperado = comRetorno.paradas[0].previsto;
  assert.equal(previstoEsperado, "00:00"); // nowMin=24*60 -> toHHMM normaliza pra 00:00

  // qualquer tela chama build() de novo ao carregar a página — isso NÃO
  // pode voltar o previsto da 2ª viagem pro horário fixo da 1ª (ex.: 05:00).
  const refeita = await ctx.FILA.build(date, "rota_candeias_madre");
  const v1 = refeita.find(f=>f.veiculoId==="v1");
  assert.equal(v1.paradas[0].previsto, previstoEsperado);
  assert.notEqual(v1.paradas[0].previsto, "05:00");
});
