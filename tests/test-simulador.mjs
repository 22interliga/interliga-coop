// Testa o motor de posição simulada (simulador.js), carregado via vm como no
// navegador. Cobre: aguardando / em-viagem / finalizado, respeito ao
// check-in real do fiscal, e a propagação de atraso (bug encontrado e
// corrigido durante a escrita destes testes — ver comentários em
// simulador.js: sem o fix, um check-in real atrasado numa parada cedo fazia
// o veículo pular direto para "finalizado").
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBrowserScript } from "./load-browser-script.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const simuladorPath = path.join(here, "..", "simulador.js");

function carregarSimulador(){
  const { Simulador } = loadBrowserScript(simuladorPath, {});
  return Simulador;
}

const DATA = "2026-01-01";
// rota de 3 paradas em linha reta, só pra geometria
const COORDS = [
  { id:"p0", lat:0, lng:0 },
  { id:"p1", lat:1, lng:1 },
  { id:"p2", lat:2, lng:2 },
];

function fila(paradas){
  return { veiculoId:"v1", paradas };
}

test("haversineKm: distância zero entre o mesmo ponto", () => {
  const S = carregarSimulador();
  assert.equal(S.haversineKm({lat:10,lng:20},{lat:10,lng:20}), 0);
});

test("haversineKm: 1 grau de latitude é aproximadamente 111km", () => {
  const S = carregarSimulador();
  const d = S.haversineKm({lat:0,lng:0},{lat:1,lng:0});
  assert.ok(Math.abs(d-111.19) < 1, `esperado ~111km, obtido ${d}`);
});

test("posicao: antes da 1ª saída -> aguardando, na origem, sem atraso", () => {
  const S = carregarSimulador();
  const row = fila([
    { previsto:"05:00", real:"" },
    { previsto:"05:15", real:"" },
    { previsto:"05:30", real:"" },
  ]);
  const agora = S.horaEpoch(DATA, "04:50");
  const p = S.posicao(DATA, row, COORDS, agora);
  assert.equal(p.status, "aguardando");
  assert.equal(p.lat, 0); assert.equal(p.lng, 0);
  assert.equal(p.atrasoMin, 0);
  assert.equal(p.fracao, 0);
});

test("posicao: depois da última parada -> finalizado, no destino", () => {
  const S = carregarSimulador();
  const row = fila([
    { previsto:"05:00", real:"" },
    { previsto:"05:15", real:"" },
    { previsto:"05:30", real:"" },
  ]);
  const agora = S.horaEpoch(DATA, "06:00");
  const p = S.posicao(DATA, row, COORDS, agora);
  assert.equal(p.status, "finalizado");
  assert.equal(p.lat, 2); assert.equal(p.lng, 2);
  assert.equal(p.fracao, 1);
  assert.equal(p.atrasoMin, 0);
});

test("posicao: no meio do trajeto -> em-viagem, sem atraso quando segue o previsto à risca", () => {
  const S = carregarSimulador();
  const row = fila([
    { previsto:"05:00", real:"" },
    { previsto:"05:15", real:"" },
    { previsto:"05:30", real:"" },
  ]);
  // exatamente na metade do trecho p0->p1 (05:00 a 05:15)
  const agora = S.horaEpoch(DATA, "05:07") + 30000; // 05:07:30
  const p = S.posicao(DATA, row, COORDS, agora);
  assert.equal(p.status, "em-viagem");
  assert.ok(p.fracao > 0.45 && p.fracao < 0.55, `fracao esperada ~0.5, obtida ${p.fracao}`);
  assert.equal(p.atrasoMin, 0);
  assert.ok(p.emMovimento);
});

test("posicao: check-in real ADIANTA a posição em relação ao previsto original", () => {
  const S = carregarSimulador();
  // fiscal confirma que o veículo já passou pela parada 1 às 05:05 (antes do
  // previsto de 05:15) — a posição deve refletir isso, não o previsto.
  const row = fila([
    { previsto:"05:00", real:"" },
    { previsto:"05:15", real:"05:05" },
    { previsto:"05:30", real:"" },
  ]);
  const agora = S.horaEpoch(DATA, "05:06");
  const p = S.posicao(DATA, row, COORDS, agora);
  // já passou da parada 1 (tempos[1] real=05:05 <= 05:06), ainda não chegou na 2
  assert.equal(p.status, "em-viagem");
  assert.equal(p.paradaAtualId, "p2");
});

test("posicao: check-in real ATRASADO não derruba o veículo direto pra 'finalizado' (bug corrigido)", () => {
  const S = carregarSimulador();
  // Fiscal confirma a parada 1 (p1, previsto 05:15) com 1h45 de atraso real
  // (07:00). As paradas seguintes (previsto 05:30, 05:45) ficariam, sem a
  // correção de monotonicidade, "no passado" em relação a 07:10 — e o
  // veículo pularia incorretamente para "finalizado".
  const row = fila([
    { previsto:"05:00", real:"" },
    { previsto:"05:15", real:"07:00" },
    { previsto:"05:30", real:"" },
    { previsto:"05:45", real:"" },
  ]);
  const coords4 = [...COORDS, { id:"p3", lat:3, lng:3 }];
  const agora = S.horaEpoch(DATA, "07:10");
  const p = S.posicao(DATA, row, coords4, agora);
  assert.notEqual(p.status, "finalizado");
  assert.equal(p.status, "em-viagem");
  assert.equal(p.paradaAtualId, "p2"); // a caminho da parada seguinte ao check-in atrasado
});

test("posicao: atraso real propaga como atrasoMin projetado para a próxima parada (fiscalização automática)", () => {
  const S = carregarSimulador();
  // Mesmo cenário acima: check-in real 1h45 atrasado na parada 1. O veículo
  // está a caminho da parada 2, cujo previsto original é 05:30 — mas, por
  // causa do atraso propagado, só deve chegar lá por volta de 07:15 (15min
  // de intervalo após o check-in real de 07:00). O atraso projetado para
  // essa parada é então de ~1h45 (105min), o que deve permitir que a
  // penalidade automática seja aplicada (atrasoMin > 0).
  const row = fila([
    { previsto:"05:00", real:"" },
    { previsto:"05:15", real:"07:00" },
    { previsto:"05:30", real:"" },
    { previsto:"05:45", real:"" },
  ]);
  const coords4 = [...COORDS, { id:"p3", lat:3, lng:3 }];
  const agora = S.horaEpoch(DATA, "07:10");
  const p = S.posicao(DATA, row, coords4, agora);
  assert.ok(p.atrasoMin > 100 && p.atrasoMin < 110, `esperado ~105min de atraso projetado, obtido ${p.atrasoMin}`);
});

test("posicao: sem nenhum check-in real, atrasoMin é sempre 0 (simulação pura segue o horário à risca)", () => {
  const S = carregarSimulador();
  const row = fila([
    { previsto:"05:00", real:"" },
    { previsto:"05:15", real:"" },
    { previsto:"05:30", real:"" },
  ]);
  for(const hhmm of ["05:00","05:05","05:10","05:14","05:29"]){
    const agora = S.horaEpoch(DATA, hhmm);
    const p = S.posicao(DATA, row, COORDS, agora);
    assert.equal(p.atrasoMin, 0, `atrasoMin deveria ser 0 às ${hhmm}, obtido ${p.atrasoMin}`);
  }
});
