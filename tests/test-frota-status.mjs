// Testa montarLinhasFrota (app.js) — CMD003 seção 01: corrige "viagens
// antigas presas". Comparar o relógio de AGORA com o horário previsto só
// faz sentido pro dia de hoje; numa data diferente (passada ou futura,
// como operacao.html permite escolher), isso virava "No horário"/
// "Atrasado" indefinidamente sem nenhum dado real registrado.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBrowserScript } from "./load-browser-script.mjs";
import fs from "node:fs";
import vm from "node:vm";

const here = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(here, "..", "db.js");
const appPath = path.join(here, "..", "app.js");

function criarLocalStorage(){
  const store = {};
  Object.defineProperties(store, {
    getItem:    { value(k){ return Object.prototype.hasOwnProperty.call(store,k) ? store[k] : null; } },
    setItem:    { value(k,v){ store[k] = String(v); } },
    removeItem: { value(k){ delete store[k]; } },
  });
  return store;
}

function novoContexto(){
  const COOP = {
    COL:"teste_", ROTA:"Candeias → Madre de Deus", ROTA_PADRAO:"r1", USE_FIRESTORE:false,
    PONTO_B_INDEX:2, TEMPO_AB_MIN:20, TOLERANCIA_MIN:3, ATRASO_MAX_EXIBICAO_MIN:180, PERFIS:[],
  };
  const ctx = { COOP, localStorage: criarLocalStorage(), document:{ addEventListener(){} } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(dbPath,"utf8"), ctx, { filename: dbPath });
  vm.runInContext(fs.readFileSync(appPath,"utf8"), ctx, { filename: appPath });
  return ctx;
}

function veiculoAtivo(id){ return { id, situacao:"Ativo", prefixo:id, proprietarioId:"p1", motoristaId:"m1" }; }
function filaRow(veiculoId, previstos){
  return { veiculoId, filaPosicao:1, paradas: previstos.map((previsto,i)=>({ id:`p${i}`, previsto })) };
}

test("montarLinhasFrota: hoje, sem check-in e horário já passado -> aguardando (nunca atrasado sem simulação)", () => {
  const ctx = novoContexto();
  const hoje = ctx.T.today();
  const nowM = ctx.T.now();
  const previstoPassado = ctx.T.toHHMM(Math.max(0, nowM - 500)); // bem antes de agora
  const fila = [filaRow("v1", [previstoPassado, previstoPassado, previstoPassado])];
  const linhas = ctx.montarLinhasFrota([veiculoAtivo("v1")], fila, [], null, hoje);
  assert.equal(linhas[0].status, "aguardando");
});

test("montarLinhasFrota: data passada sem nenhum check-in -> sem-registro (não fica 'No horário' pra sempre)", () => {
  const ctx = novoContexto();
  const ontem = "2020-01-01";
  const fila = [filaRow("v1", ["05:00","05:30","06:00"])];
  const linhas = ctx.montarLinhasFrota([veiculoAtivo("v1")], fila, [], null, ontem);
  assert.equal(linhas[0].status, "sem-registro");
});

test("montarLinhasFrota: data futura sem check-in -> aguardando, nunca atrasado", () => {
  const ctx = novoContexto();
  const futuro = "2099-01-01";
  const fila = [filaRow("v1", ["05:00","05:30","06:00"])];
  const linhas = ctx.montarLinhasFrota([veiculoAtivo("v1")], fila, [], null, futuro);
  assert.equal(linhas[0].status, "aguardando");
});

test("montarLinhasFrota: data passada mas viagem registrada como finalizada permanece 'finalizado'", () => {
  const ctx = novoContexto();
  const ontem = "2020-01-01";
  const row = filaRow("v1", ["05:00","05:30","06:00"]);
  row.paradas.forEach(p => p.real = p.previsto);
  const linhas = ctx.montarLinhasFrota([veiculoAtivo("v1")], [row], [], null, ontem);
  assert.equal(linhas[0].status, "finalizado");
});

test("montarLinhasFrota: sem parâmetro de data, usa hoje por padrão (comportamento antigo preservado)", () => {
  const ctx = novoContexto();
  const nowM = ctx.T.now();
  const previstoPassado = ctx.T.toHHMM(Math.max(0, nowM - 500));
  const fila = [filaRow("v1", [previstoPassado, previstoPassado, previstoPassado])];
  const linhas = ctx.montarLinhasFrota([veiculoAtivo("v1")], fila, [], null);
  assert.equal(linhas[0].status, "aguardando");
});
