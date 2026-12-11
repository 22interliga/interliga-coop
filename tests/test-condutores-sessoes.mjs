// CMD003 retificação — "responsabilidade sobre motoristas": quem autoriza,
// bloqueia e designa responsável pela gestão dos motoristas de um veículo é
// o PROPRIETÁRIO (ou o responsavelId que ele designar) — nunca a Operação.
// Testa window.Condutores (autorização) e window.Sessoes (condução ativa,
// equivalente simulado da "sessão GPS" — este projeto é web, não há app
// Android nem GPS real aqui) definidos em db.js.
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
  const COOP = { COL:"teste_", ROTA:"Candeias (BA) → Madre de Deus (BA)", ROTA_PADRAO:"rota_candeias_madre", USE_FIRESTORE:false };
  const ctx = loadBrowserScript(dbPath, { COOP, localStorage: criarLocalStorage() });
  await ctx.seedIfEmpty();
  return ctx;
}

test("Condutores.podeGerenciar: só o proprietário do veículo (sem responsável designado)", async () => {
  const ctx = await novoContexto();
  const v1 = await ctx.DB.get("veiculos", "v1"); // proprietarioId: prop1
  assert.equal(await ctx.Condutores.podeGerenciar("v1", v1.proprietarioId), true);
  assert.equal(await ctx.Condutores.podeGerenciar("v1", "prop2"), false);
  assert.equal(await ctx.Condutores.podeGerenciar("v1", "sup1"), false); // Operação não gerencia
});

test("Condutores.definirResponsavel: delegado passa a poder gerenciar, outros continuam sem acesso", async () => {
  const ctx = await novoContexto();
  const v1 = await ctx.DB.get("veiculos", "v1");
  await assert.rejects(() => ctx.Condutores.definirResponsavel("v1", "prop2", "prop2"), /proprietário titular/);
  await ctx.Condutores.definirResponsavel("v1", "prop2", v1.proprietarioId);
  assert.equal(await ctx.Condutores.podeGerenciar("v1", "prop2"), true);
  assert.equal(await ctx.Condutores.podeGerenciar("v1", "prop3"), false);
});

test("Condutores.autorizar: recusa quando quem pede não é dono nem responsável", async () => {
  const ctx = await novoContexto();
  await assert.rejects(() => ctx.Condutores.autorizar("v1", "mot9", "prop2"), /proprietário/);
  const auts = await ctx.Condutores.listarPorVeiculo("v1");
  assert.equal(auts.some(a=>a.motoristaId==="mot9"), false);
});

test("Condutores.autorizar/bloquear: dono autoriza um 3º motorista e depois bloqueia", async () => {
  const ctx = await novoContexto();
  const v1 = await ctx.DB.get("veiculos", "v1");
  assert.equal(await ctx.Condutores.podeConduzir("v1", "mot9"), false);
  const aut = await ctx.Condutores.autorizar("v1", "mot9", v1.proprietarioId);
  assert.equal(await ctx.Condutores.podeConduzir("v1", "mot9"), true);
  await ctx.Condutores.bloquear(aut.id, v1.proprietarioId);
  assert.equal(await ctx.Condutores.podeConduzir("v1", "mot9"), false);
});

test("seed: titular e cobrador já nascem autorizados pelo proprietário", async () => {
  const ctx = await novoContexto();
  const v1 = await ctx.DB.get("veiculos", "v1");
  assert.equal(await ctx.Condutores.podeConduzir("v1", v1.motoristaId), true);
  assert.equal(await ctx.Condutores.podeConduzir("v1", v1.cobradorId), true);
  assert.equal(await ctx.Condutores.podeConduzir("v1", "mot_nao_autorizado"), false);
});

test("Sessoes.assumir: recusa motorista sem autorização", async () => {
  const ctx = await novoContexto();
  await assert.rejects(() => ctx.Sessoes.assumir("v1", "mot_nao_autorizado"), /não está autorizado/);
});

test("Sessoes.assumir: motorista autorizado assume, motoristaAtualId reflete a sessão", async () => {
  const ctx = await novoContexto();
  const v1 = await ctx.DB.get("veiculos", "v1");
  assert.equal(await ctx.Sessoes.motoristaAtualId("v1"), v1.motoristaId); // antes de assumir, cai no titular
  await ctx.Sessoes.assumir("v1", v1.cobradorId);
  assert.equal(await ctx.Sessoes.motoristaAtualId("v1"), v1.cobradorId);
});

test("Sessoes.assumir: impede 2 motoristas ativos no mesmo veículo ao mesmo tempo", async () => {
  const ctx = await novoContexto();
  const v1 = await ctx.DB.get("veiculos", "v1");
  await ctx.Sessoes.assumir("v1", v1.motoristaId);
  await assert.rejects(() => ctx.Sessoes.assumir("v1", v1.cobradorId), /em condução por outro motorista/);
});

test("Sessoes.assumir: impede 1 motorista conduzindo 2 veículos ao mesmo tempo", async () => {
  const ctx = await novoContexto();
  const v1 = await ctx.DB.get("veiculos", "v1");
  const v2 = await ctx.DB.get("veiculos", "v2");
  await ctx.Condutores.autorizar("v2", v1.motoristaId, v2.proprietarioId); // mesmo motorista autorizado nos 2
  await ctx.Sessoes.assumir("v1", v1.motoristaId);
  await assert.rejects(() => ctx.Sessoes.assumir("v2", v1.motoristaId), /já está conduzindo outro veículo/);
});

test("Sessoes.trocar: transfere a condução preservando só 1 sessão aberta", async () => {
  const ctx = await novoContexto();
  const v1 = await ctx.DB.get("veiculos", "v1");
  await ctx.Sessoes.assumir("v1", v1.motoristaId);
  await ctx.Sessoes.trocar("v1", v1.cobradorId);
  assert.equal(await ctx.Sessoes.motoristaAtualId("v1"), v1.cobradorId);
  const todas = await ctx.DB.all("sessoesCondutor");
  const abertas = todas.filter(s=>s.veiculoId==="v1" && !s.encerradoEm);
  assert.equal(abertas.length, 1);
  assert.equal(abertas[0].motoristaId, v1.cobradorId);
});

test("Sessoes.trocar: recusa motorista não autorizado", async () => {
  const ctx = await novoContexto();
  const v1 = await ctx.DB.get("veiculos", "v1");
  await ctx.Sessoes.assumir("v1", v1.motoristaId);
  await assert.rejects(() => ctx.Sessoes.trocar("v1", "mot_nao_autorizado"), /não está autorizado/);
});

test("Sessoes.encerrar: libera o veículo e o motorista para novas sessões", async () => {
  const ctx = await novoContexto();
  const v1 = await ctx.DB.get("veiculos", "v1");
  const v2 = await ctx.DB.get("veiculos", "v2");
  await ctx.Condutores.autorizar("v2", v1.motoristaId, v2.proprietarioId);
  await ctx.Sessoes.assumir("v1", v1.motoristaId);
  await ctx.Sessoes.encerrar("v1");
  assert.equal(await ctx.Sessoes.ativaPara("v1"), null);
  await ctx.Sessoes.assumir("v2", v1.motoristaId); // mesmo motorista, agora livre, noutro veículo
  assert.equal(await ctx.Sessoes.motoristaAtualId("v2"), v1.motoristaId);
});

test("Condutores.bloquear: motorista bloqueado em condução tem a sessão encerrada automaticamente", async () => {
  const ctx = await novoContexto();
  const v1 = await ctx.DB.get("veiculos", "v1");
  await ctx.Sessoes.assumir("v1", v1.cobradorId);
  const auts = await ctx.Condutores.listarPorVeiculo("v1");
  const autCobrador = auts.find(a=>a.motoristaId===v1.cobradorId);
  await ctx.Condutores.bloquear(autCobrador.id, v1.proprietarioId);
  assert.equal(await ctx.Sessoes.ativaPara("v1"), null);
});

test("Fila/penalidades do veículo não são afetadas por autorizar/trocar motorista", async () => {
  const ctx = await novoContexto();
  const v1 = await ctx.DB.get("veiculos", "v1");
  const fila = await ctx.FILA.build("2026-12-09", "rota_candeias_madre");
  const antes = fila.find(f=>f.veiculoId==="v1");
  await ctx.Sessoes.assumir("v1", v1.cobradorId);
  await ctx.Sessoes.trocar("v1", v1.motoristaId);
  const filaDepois = await ctx.FILA.get("2026-12-09");
  const depois = filaDepois.find(f=>f.veiculoId==="v1");
  assert.equal(depois.id, antes.id);
  assert.equal(depois.filaPosicao, antes.filaPosicao);
});

test("Turnos: proprietário e delegado podem programar; operação, sobreposição e condutor bloqueado são recusados", async () => {
  const ctx = await novoContexto();
  const v = await ctx.DB.get("veiculos","v1");
  const [a,b] = (await ctx.Condutores.listarPorVeiculo(v.id)).filter(a=>a.status==="ativo");
  const primeiro = {veiculoId:v.id,motoristaId:a.motoristaId,inicio:"2026-12-11T08:00",fim:"2026-12-11T10:00"};
  await assert.rejects(()=>ctx.Turnos.agendar(primeiro,"sup1"),/responsável/);
  await ctx.Turnos.agendar(primeiro,v.proprietarioId);
  await ctx.Condutores.definirResponsavel(v.id,"prop2",v.proprietarioId);
  const segundo = {...primeiro,motoristaId:b.motoristaId,inicio:"2026-12-11T10:00",fim:"2026-12-11T11:00"};
  await assert.rejects(()=>ctx.Turnos.agendar({...segundo,inicio:"2026-12-11T09:59"},"prop2"),/já tem turno/);
  const salvo = await ctx.Turnos.agendar(segundo,"prop2");
  assert.equal((await ctx.Turnos.listar(v.id)).length,2);
  await assert.rejects(()=>ctx.Turnos.remover(v.id,salvo.id,"sup1"),/responsável/);
  await ctx.Turnos.remover(v.id,salvo.id,"prop2");
  assert.equal((await ctx.Turnos.listar(v.id)).length,1);
  await assert.rejects(()=>ctx.Turnos.agendar({...segundo,motoristaId:"inexistente"},"prop2"),/autorizado/);
});
