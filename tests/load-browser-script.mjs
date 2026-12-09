// Carrega um arquivo <script> de navegador (IIFE que faz window.X = {...})
// dentro de um vm.Context Node, para testar o MESMO código que roda no
// browser sem precisar reimplementar a lógica nos testes.
import vm from "node:vm";
import fs from "node:fs";

export function loadBrowserScript(path, extraGlobals = {}) {
  const code = fs.readFileSync(path, "utf8");
  const context = { console, ...extraGlobals };
  context.window = context; // window === globalThis, como no navegador real
  vm.createContext(context);
  vm.runInContext(code, context, { filename: path });
  return context;
}
