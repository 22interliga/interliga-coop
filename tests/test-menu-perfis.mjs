// "CORREÇÃO OBRIGATÓRIA — MENU RESPONSIVO" — valida de fato cada perfil,
// não só aparência. Encontrado testando ao vivo: motorista.html e
// proprietario.html não estavam na lista NAV (app.js), então o menu desses
// dois perfis abria vazio — o <nav> existia, o ícone virava "x", mas sem
// nenhum link dentro. Este teste trava essa classe de bug para os 6
// perfis: todo perfil tem que enxergar pelo menos 1 link no menu.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBrowserScript } from "./load-browser-script.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const appPath = path.join(here, "..", "app.js");

function novoContexto(){
  const COOP = { COL:"teste_", PERFIS:["Administrador","Presidente","Supervisor","Fiscal","Proprietário","Motorista"] };
  const document = { addEventListener(){}, querySelector(){ return null; }, querySelectorAll(){ return []; } };
  const localStorage = { getItem(){return null;}, setItem(){}, removeItem(){} };
  return loadBrowserScript(appPath, { COOP, document, localStorage });
}

test("todo perfil (dos 6) enxerga pelo menos 1 link navegável no menu (NAV x PAGE_ROLES)", () => {
  const ctx = novoContexto();
  for(const perfil of ["Administrador","Presidente","Supervisor","Fiscal","Proprietário","Motorista"]){
    const visiveis = ctx.NAV.filter(([pagina]) => (ctx.PAGE_ROLES[pagina]||[]).includes(perfil));
    assert.ok(visiveis.length >= 1, `perfil "${perfil}" não tem nenhum link visível no menu — NAV está sem a página dele`);
  }
});

test("toda página de PAGE_ROLES está em NAV (menu nunca fica vazio por página esquecida)", () => {
  const ctx = novoContexto();
  const paginasNoNav = new Set(ctx.NAV.map(([pagina]) => pagina));
  for(const pagina of Object.keys(ctx.PAGE_ROLES)){
    assert.ok(paginasNoNav.has(pagina), `"${pagina}" está em PAGE_ROLES mas não está em NAV`);
  }
});
