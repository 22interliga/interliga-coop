// CMD005-G — ajuste fino do painel TV: percurso simulado, agrupamento
// geográfico, logomarca por cooperativa e regras do layout.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';

const ler = f => readFileSync(new URL('../'+f,import.meta.url),'utf8');
const window = {};
const ctx = vm.createContext({ window, console, document:{addEventListener(){}}, localStorage:{getItem:()=>null,setItem(){},removeItem(){}}, setInterval, clearInterval });
vm.runInContext(ler('mapa.js'),ctx); vm.runInContext(ler('simulador.js'),ctx);
const { Mapa, Simulador:S } = window;
const DATA='2026-12-18';
const COORDS=[{id:'a',lat:-12.67,lng:-38.54},{id:'b',lat:-12.65,lng:-38.57},{id:'c',lat:-12.73,lng:-38.62}];
const row={veiculoId:'v1',paradas:[{previsto:'08:00'},{previsto:'08:20'},{previsto:'09:00'}]};
const as=(h,m)=>S.horaEpoch(DATA,`${h}:${m}`);

// distância (m) do ponto à linha do percurso
function desvio(p,linha){
  const X=q=>[q[1]*108000,q[0]*111000], q=X([p.lat,p.lng]);
  return Math.min(...linha.slice(1).map((e,i)=>{
    const s=X(linha[i]),t=X(e),d=[t[0]-s[0],t[1]-s[1]];
    const k=Math.max(0,Math.min(1,((q[0]-s[0])*d[0]+(q[1]-s[1])*d[1])/(d[0]**2+d[1]**2||1)));
    return Math.hypot(q[0]-s[0]-k*d[0],q[1]-s[1]-k*d[1]);
  }));
}

test('CMD005-G veículo simulado avança sobre o percurso desenhado, sem recuar', ()=>{
  for(const sentido of ['ida','volta']){
    const ida=Mapa.percurso(COORDS);
    const coords=sentido==='ida'?COORDS:[...COORDS].reverse(), linha=sentido==='ida'?ida:[...ida].reverse();
    let antes=null, andou=0;
    for(let m=1;m<60;m++){
      const p=S.posicao(DATA,row,coords,as(8,0)+m*60000,linha);
      assert.equal(p.status,'em-viagem');
      assert.ok(desvio(p,ida)<5,`${sentido} min ${m}: fora do percurso`);
      if(antes){ const d=S.haversineKm(antes,p); assert.ok(d>0,'parado em viagem'); assert.ok(d<1,'salto de posição'); andou+=d; }
      antes=p;
    }
    assert.ok(andou>S.haversineKm(COORDS[0],COORDS[1])+S.haversineKm(COORDS[1],COORDS[2])-1);
  }
});

test('CMD005-G percurso passa exatamente pelas paradas nos horários da escala', ()=>{
  const linha=Mapa.percurso(COORDS), p=S.posicao(DATA,row,COORDS,as(8,20),linha);
  assert.ok(S.haversineKm(p,COORDS[1])<.001);
  assert.equal(S.posicao(DATA,row,COORDS,as(7,50),linha).status,'aguardando');
  assert.equal(S.posicao(DATA,row,COORDS,as(9,0),linha).status,'finalizado');
});

test('CMD005-G só agrupa quem está perto na tela E no terreno; pontos não são alterados', ()=>{
  const pontos=[{x:100,y:100,km:0},{x:104,y:100,km:.1},{x:110,y:100,km:3}], copia=JSON.stringify(pontos);
  const viz=(i,j)=>Math.abs(pontos[i].km-pontos[j].km)<=.4;
  const t=gs=>Array.from(gs,g=>g.membros.length).sort().join();
  assert.equal(t(Mapa.agrupar(pontos,34)),'3');
  assert.equal(t(Mapa.agrupar(pontos,34,viz)),'1,2');
  assert.equal(JSON.stringify(pontos),copia);
  assert.equal(Mapa.RAIO_GRUPO_M,400);
  const m=ler('mapa.js');
  assert.match(m,/distanciaM\(conjunto\[i\]\.pos,conjunto\[j\]\.pos\)<=RAIO_GRUPO_M/);
  // em viagem e parados são agrupados em conjuntos separados
  assert.match(m,/\[pixels\.filter\(p=>!sozinho\(p\)&&!parado\(p\)\),pixels\.filter\(p=>!sozinho\(p\)&&parado\(p\)\)\]/);
});

test('CMD005-G logomarca da cooperativa aceita só imagem embutida pequena', ()=>{
  const app=ler('app.js').replace(/\r\n/g,'\n');
  const trecho=app.slice(app.indexOf('const LOGO_COOP_MAX'),app.indexOf('function frotaKpisHTML'));
  const logo=vm.runInNewContext(trecho+';logoCooperativa');
  const boa='data:image/webp;base64,UklGRg==';
  assert.equal(logo({logo:boa}),boa);
  for(const ruim of [undefined,null,{}, {logo:''},{logo:'https://exemplo.test/x.png'},{logo:'data:image/svg+xml;base64,PHN2Zz4='},
    {logo:'data:image/png;base64,AA"onerror=x'},{logo:'data:image/png;base64,'+'A'.repeat(50000)}]) assert.equal(logo(ruim),'');
  const cad=ler('cadastros.html');
  assert.match(cad,/\.\.\.COOP_DATA,/); assert.match(cad,/logo: logoPendente/);
  assert.doesNotMatch(cad,/createObjectURL/,'blob: é barrado pela CSP do piloto');
});

test('CMD005-G painel TV: oito indicadores numa linha, cinco próximas saídas e marca Interliga preservada', ()=>{
  const h=ler('painel-tv.html');
  assert.match(h,/grid-template-columns:repeat\(8,minmax\(0,1fr\)\)/);
  assert.match(h,/@media\(max-width:1100px\) and \(orientation:portrait\)\{\.tv-kpis/);
  assert.match(h,/const PROXIMAS = 5/);
  assert.match(h,/<img src="marca-interliga\.webp" alt="Interliga Tecnologia">/);
  assert.match(h,/id="logoCoop"/);
  assert.match(h,/paginas\[tela\]\+\+/);
  for(const c of ['Prefixo','Motorista','Sentido','Previsto','Real','Atraso','Situação']) assert.ok(h.includes('<span>'+c+'</span>'),c);
});

test('CMD005-G rotação da TV: 20 s por padrão, limites e tela fixa', ()=>{
  const app=ler('app.js').replace(/\r\n/g,'\n');
  const r=vm.runInNewContext(app.slice(app.indexOf('const TELAS_TV'),app.indexOf('function rotacaoTvCamposHTML'))+';rotacaoTv');
  const v=c=>{const x=r(c);return [x.segundos,x.tela].join();};
  assert.equal(v({}),'20,alternar'); assert.equal(v({TV_SEGUNDOS:45,TV_TELA:'2'}),'45,2');
  for(const ruim of [5,601,'x',null]) assert.equal(v({TV_SEGUNDOS:ruim,TV_TELA:'toString'}),'20,alternar');
});
