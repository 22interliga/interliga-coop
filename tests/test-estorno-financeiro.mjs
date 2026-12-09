// CMD003 seção 07 — "substituir exclusão simples de lançamentos consolidados
// por estorno auditado" e "preservar o histórico anual". Testa
// estornarLancamento (app.js): o lançamento original nunca é apagado.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBrowserScript } from "./load-browser-script.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const appPath = path.join(here, "..", "app.js");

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

// Mínimo de DB real (igual ao db.js, sem puxar o arquivo inteiro) — só o
// que estornarLancamento usa: DB.get/put/uid sobre localStorage, e T.today().
function novoContexto(){
  const localStorage = criarLocalStorage();
  const COOP = { COL:"teste_", LINK_VIAGEM_SEGREDO:"x" };
  const document = { addEventListener(){}, querySelector(){ return null; }, querySelectorAll(){ return []; } };
  const DB = {
    _col(c){ return JSON.parse(localStorage.getItem(COOP.COL+c) || "[]"); },
    _save(c,arr){ localStorage.setItem(COOP.COL+c, JSON.stringify(arr)); },
    async all(c){ return this._col(c); },
    async get(c,id){ return this._col(c).find(x=>x.id===id) || null; },
    async put(c,obj){ if(!obj.id) obj.id = this.uid(); const arr=this._col(c); const i=arr.findIndex(x=>x.id===obj.id); if(i>=0) arr[i]=obj; else arr.push(obj); this._save(c,arr); return obj; },
    uid(){ return "id"+Math.random().toString(36).slice(2); },
  };
  const T = { today(){ return "2026-12-09"; } };
  const ctx = loadBrowserScript(appPath, { COOP, document, localStorage, DB, T });
  return ctx;
}

test("estornarLancamento: cria lançamento invertido e preserva o original (não apaga)", async () => {
  const ctx = novoContexto();
  const original = await ctx.DB.put("financeiro", { tipo:"Mensalidade", valor:800, descricao:"Cota prop1", data:"2026-11-15" });
  const estorno = await ctx.estornarLancamento(original.id);

  const todos = await ctx.DB.all("financeiro");
  assert.equal(todos.length, 2); // original + estorno, nunca 1 (nada foi apagado)
  const originalDepois = await ctx.DB.get("financeiro", original.id);
  assert.ok(originalDepois.estornadoEm);
  assert.equal(estorno.valor, -800);
  assert.equal(estorno.estornoDeId, original.id);
  assert.equal(todos.reduce((s,f)=>s+f.valor,0), 0); // caixa fecha certo
});

test("estornarLancamento: recusa estornar o mesmo lançamento 2 vezes", async () => {
  const ctx = novoContexto();
  const original = await ctx.DB.put("financeiro", { tipo:"Despesa", valor:-200, descricao:"x", data:"2026-11-15" });
  await ctx.estornarLancamento(original.id);
  await assert.rejects(() => ctx.estornarLancamento(original.id), /já foi estornado/);
});

test("estornarLancamento: recusa estornar um estorno", async () => {
  const ctx = novoContexto();
  const original = await ctx.DB.put("financeiro", { tipo:"Receita", valor:100, descricao:"x", data:"2026-11-15" });
  const estorno = await ctx.estornarLancamento(original.id);
  await assert.rejects(() => ctx.estornarLancamento(estorno.id), /não pode ser estornado/);
});

test("estornarLancamento: recusa lançamento inexistente", async () => {
  const ctx = novoContexto();
  await assert.rejects(() => ctx.estornarLancamento("id_que_nao_existe"), /não encontrado/);
});
