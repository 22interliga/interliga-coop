// CMD005-C — refinamento visual e operacional do mapa.
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';

const window={};
vm.runInNewContext(readFileSync(new URL('../mapa.js',import.meta.url),'utf8'),{window});
const { agrupar, classificar, textoAviso, CATEGORIAS } = window.Mapa;

test('cmd005-c: cinco categorias com as cores oficiais', ()=>{
  assert.deepEqual([...Object.keys(CATEGORIAS)], ['viagem','aguardando','congestionamento','critica','indisponivel']);
  assert.equal(CATEGORIAS.viagem.cor, '#15803d');
  assert.equal(CATEGORIAS.aguardando.cor, '#1d4ed8');
  assert.equal(CATEGORIAS.congestionamento.cor, '#facc15');
  assert.equal(CATEGORIAS.critica.cor, '#b91c1c');
  assert.equal(CATEGORIAS.indisponivel.cor, '#6b7280');
});

test('cmd005-c: classificação por situação, ocorrência e sinal', ()=>{
  const c=(status,extra={},oc,term=false)=>classificar({status,origem:'simulacao',...extra},oc,term);
  assert.equal(c('em-viagem').cat,'viagem');
  assert.equal(c('atrasado').cat,'viagem');
  assert.equal(c('aguardando').cat,'aguardando');
  assert.equal(c('liberada').cat,'aguardando');
  assert.equal(c('indisponivel').cat,'indisponivel');
  assert.equal(c('sem-sinal').marca,'sem-sinal');
  assert.equal(c('em-viagem',{},{kind:'congestionamento',rotulo:'Congestionamento'}).cat,'congestionamento');
  assert.equal(c('em-viagem',{},{kind:'quebra',rotulo:'Carro quebrou'}).cat,'critica');
  assert.equal(c('em-viagem',{},{kind:'acidente',rotulo:'Acidente'}).cat,'critica');
  // GPS real: parado no terminal aguarda saída; parado na via segue em viagem.
  assert.equal(classificar({status:'parado',origem:'gps',fresh:true},null,true).cat,'aguardando');
  assert.equal(classificar({status:'parado',origem:'gps',fresh:true},null,false).cat,'viagem');
  // Posição antiga: cinza com indicação específica de sem sinal.
  const antigo=classificar({status:'em-movimento',origem:'gps',fresh:false},null,false);
  assert.equal(antigo.cat,'indisponivel'); assert.equal(antigo.marca,'sem-sinal');
  assert.equal(classificar({status:'fora-de-turno',origem:'gps',fresh:false},null,false).marca,'fora-de-turno');
});

test('cmd005-c: agrupamento ancorado em posição real, sem coordenada inventada', ()=>{
  const terminal=Array.from({length:30},(_,i)=>({x:200+(i%3),y:300+(i%2),id:i}));
  const longe=[{x:600,y:100,id:'a'},{x:20,y:20,id:'b'}];
  const pontos=[...terminal,...longe];
  const grupos=agrupar(pontos,34);
  assert.equal(grupos.length,3);
  const grande=grupos.find(g=>g.membros.length===30);
  assert.ok(grande, 'os 30 veículos do terminal formam um único grupo');
  assert.ok(grande.membros.includes(grande.ancora), 'a âncora é um dos próprios veículos');
  const todos=[...grupos.flatMap(g=>[...g.membros])].sort((a,b)=>a-b); // arrays do vm têm outro protótipo
  assert.deepEqual(todos, pontos.map((_,i)=>i), 'cada veículo aparece em exatamente um grupo');
  assert.ok(grupos.filter(g=>g.membros.length===1).length===2);
});

test('cmd005-c: aviso de fonte segue o estado efetivo da transmissão', ()=>{
  const rota={pad:()=>({contains:([lat])=>lat<0})};
  const base={rota,posicoes:new Map(),transmissao:{falha:false,recebidoEm:null,ultimoTick:null}};
  const agora=Date.UTC(2026,11,16,15,0,0);
  assert.match(textoAviso({...base,real:false},agora).texto,/^Simulação parada/);
  assert.match(textoAviso({...base,real:false,transmissao:{ultimoTick:agora-3000}},agora).texto,/^Simulação em curso/);
  assert.match(textoAviso({...base,real:false,transmissao:{ultimoTick:agora-60000}},agora).texto,/^Simulação pausada/);
  assert.match(textoAviso({...base,real:true},agora).texto,/conectando/);
  assert.equal(textoAviso({...base,real:true,transmissao:{falha:true,recebidoEm:agora-60000}},agora).tipo,'falha');
  assert.match(textoAviso({...base,real:true,transmissao:{falha:false,recebidoEm:agora}},agora).texto,/nenhum veículo transmitindo/);
  const posicoes=new Map([
    ['P1',{lat:-12.6,lng:-38.5,status:'em-movimento',fresh:true}],
    ['P2',{lat:-12.7,lng:-38.6,status:'sem-sinal',fresh:false}],
    ['P3',{lat:10,lng:10,status:'parado',fresh:true}],
  ]);
  const r=textoAviso({...base,real:true,posicoes,transmissao:{falha:false,recebidoEm:agora}},agora);
  assert.equal(r.tipo,'real');
  assert.match(r.texto,/GPS real · 2 transmitindo agora · 1 sem sinal .* 1 fora da área do percurso/);
  // Nunca dizer "simulação" com sessão real, nem "GPS real" na demonstração.
  assert.doesNotMatch(r.texto,/Simula/);
  assert.doesNotMatch(textoAviso({...base,real:false},agora).texto,/GPS real ·/);
});

test('cmd005-c: nenhum <script> embutido em texto de código (regressão do fiscal.html)', ()=>{
  const dir=new URL('../',import.meta.url);
  for(const nome of readdirSync(dir).filter(n=>n.endsWith('.html'))){
    const html=readFileSync(new URL(nome,dir),'utf8');
    const blocos=[...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
    for(const js of blocos){
      assert.doesNotMatch(js,/<script/i,`${nome}: tag <script> dentro de um script embutido fecha o código antes da hora`);
      assert.doesNotThrow(()=>new vm.Script(js.includes('await ')?`(async()=>{${js}\n})`:js),`${nome}: script embutido não compila`);
    }
  }
});
