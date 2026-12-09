// CMD003 seção 04 — "proteger links individuais e QR Codes...com validade e
// escopo por viagem". Testa gerarTokenViagem/validarTokenViagem (app.js).
// Ressalva já documentada em config.js: o segredo roda no navegador, isto
// não é segurança de produção — só evita um link que nunca expira e serve
// pra qualquer data/veículo trocando a querystring à mão.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBrowserScript } from "./load-browser-script.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const appPath = path.join(here, "..", "app.js");

function novoContexto(){
  const COOP = { LINK_VIAGEM_SEGREDO:"segredo-teste", LINK_VIAGEM_VALIDADE_HORAS:24, COL:"teste_" };
  const document = { addEventListener(){}, querySelector(){ return null; }, querySelectorAll(){ return []; } };
  return loadBrowserScript(appPath, { COOP, document, localStorage:{ getItem(){return null;}, setItem(){}, removeItem(){} } });
}

test("gerarTokenViagem + validarTokenViagem: token recém-gerado é válido", () => {
  const ctx = novoContexto();
  const { expiraEm, assinatura } = ctx.gerarTokenViagem("2026-12-09", "v1");
  const r = ctx.validarTokenViagem("2026-12-09", "v1", expiraEm, assinatura);
  assert.equal(r.ok, true);
});

test("validarTokenViagem: recusa sem exp/sig (link no formato antigo)", () => {
  const ctx = novoContexto();
  const r = ctx.validarTokenViagem("2026-12-09", "v1", null, null);
  assert.equal(r.ok, false);
  assert.match(r.motivo, /formato antigo/);
});

test("validarTokenViagem: recusa assinatura trocada (outro veículo)", () => {
  const ctx = novoContexto();
  const { expiraEm, assinatura } = ctx.gerarTokenViagem("2026-12-09", "v1");
  const r = ctx.validarTokenViagem("2026-12-09", "v2", expiraEm, assinatura); // escopo diferente
  assert.equal(r.ok, false);
  assert.match(r.motivo, /inválido/);
});

test("validarTokenViagem: recusa assinatura trocada (outra data)", () => {
  const ctx = novoContexto();
  const { expiraEm, assinatura } = ctx.gerarTokenViagem("2026-12-09", "v1");
  const r = ctx.validarTokenViagem("2026-12-10", "v1", expiraEm, assinatura);
  assert.equal(r.ok, false);
});

test("validarTokenViagem: recusa link expirado", () => {
  const ctx = novoContexto();
  const { assinatura } = ctx.gerarTokenViagem("2026-12-09", "v1", 24);
  const expiradoEm = Date.now() - 1000; // já passou
  const r = ctx.validarTokenViagem("2026-12-09", "v1", expiradoEm, assinatura);
  assert.equal(r.ok, false);
  assert.match(r.motivo, /[Ee]xpirado/);
});

test("validarTokenViagem: recusa expiraEm adulterado (estende a validade sem refazer a assinatura)", () => {
  const ctx = novoContexto();
  const { expiraEm, assinatura } = ctx.gerarTokenViagem("2026-12-09", "v1", 1);
  const expiraEmAdulterado = expiraEm + 999999999; // tenta "esticar" a validade
  const r = ctx.validarTokenViagem("2026-12-09", "v1", expiraEmAdulterado, assinatura);
  assert.equal(r.ok, false);
  assert.match(r.motivo, /inválido/);
});
