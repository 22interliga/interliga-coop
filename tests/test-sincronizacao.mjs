// CMD005-F — sincronização centralizada (D1) e credencial do painel TV.
// Usa o MESMO Worker (route) sobre SQLite em memória com as 3 migrações.
import { DatabaseSync } from 'node:sqlite';
import { createHash,randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { route } from '../cloudflare/worker.mjs';
import { podeLer,podeGravar,colecaoValida } from '../cloudflare/sincronizacao.mjs';

const mig = n => readFileSync(new URL('../cloudflare/migrations/'+n,import.meta.url),'utf8');
function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  for(const n of ['0001_piloto.sql','0002_ocorrencias.sql','0003_sincronizacao.sql'])db.exec(mig(n));
  const adapter={
    prepare(sql){return {bind(...args){return {
      first:async()=>db.prepare(sql).get(...args)||null,
      all:async()=>({results:db.prepare(sql).all(...args)}),
      run:async()=>({meta:db.prepare(sql).run(...args)}),
    };}};},
    // como no D1: o lote é uma transação, executada em ordem
    batch:async cmds=>{db.exec('BEGIN');try{const r=[];for(const c of cmds)r.push(await c.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}},
  };
  const limiter={limit:async()=>({success:true})};
  const env={DB:adapter,RETENTION_HOURS:'1',LOGIN_LIMIT:limiter,API_LIMIT:limiter,
    ASSETS:{fetch:async()=>new Response('não encontrado',{status:404})}};
  const password='cd'.repeat(24);
  db.exec("INSERT INTO tenants VALUES('a'),('b')");
  for(const [name,tenant,role] of [['ops','a','operacao'],['pres','a','presidente'],['fis','a','fiscal'],['dono','a','proprietario'],
    ['mot','a','motorista'],['tv','a','tv'],['opsB','b','operacao']]){
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(name,tenant,role,createHash('sha256').update(name+'\0'+password).digest('hex'));
  }
  let time=Date.parse('2026-12-18T12:00:00Z');
  const req=(path,token,data)=>route(new Request('https://fixture.test'+path,{
    method:data?'POST':'GET',headers:token?{Authorization:'Bearer '+token}:{},body:data?JSON.stringify(data):undefined,
  }),env,time);
  const login=async name=>(await (await req('/login',null,{name,password})).json());
  const lote=async(token,ops)=>(await req('/dados/lote',token,{ops})).json();
  const mudancas=async(token,desde=0)=>(await req('/dados/mudancas?desde='+desde,token)).json();
  return {db,req,login,lote,mudancas,advance:ms=>time+=ms,now:()=>time};
}
const op=(col,id,data,base=0)=>({opId:randomUUID(),col,id,data,base});

test('CMD005-F matriz de permissões por papel e coleção',()=>{
  assert.ok(colecaoValida('fila_2026-12-18')); assert.ok(!colecaoValida('fila_x')); assert.ok(!colecaoValida('telemetria_live'));
  assert.ok(podeGravar('operacao','fila_2026-12-18')); assert.ok(podeGravar('fiscal','fila_2026-12-18'));
  assert.ok(!podeGravar('tv','veiculos')); assert.ok(!podeGravar('motorista','fila_2026-12-18'));
  assert.ok(podeGravar('presidente','financeiro')); assert.ok(!podeGravar('operacao','financeiro'));
  assert.ok(!podeLer('fiscal','financeiro')); assert.ok(!podeLer('tv','financeiro')); assert.ok(!podeLer('motorista','auditlog'));
  assert.ok(podeLer('tv','fila_2026-12-18')); assert.ok(!podeLer('tv','penalidades'));
});

test('CMD005-F login informa o tenant; /sessao identifica sessão e papel',async t=>{
  const f=fixture(t);
  const s=await f.login('ops');
  assert.equal(s.tenant,'a');
  const sessao=await (await f.req('/sessao',s.token)).json();
  assert.deepEqual([sessao.tenant,sessao.role,sessao.dispositivo],['a','operacao',null]);
  assert.equal((await f.req('/dados/mudancas')).status,401);
});

test('CMD005-F gravação, versão, conflito, duplicidade e histórico entre dois aparelhos',async t=>{
  const f=fixture(t);
  const [a,b]=[(await f.login('ops')).token,(await f.login('ops')).token]; // duas sessões independentes
  const primeira=op('fila_2026-12-18','v1',{veiculoId:'v1',filaPosicao:1});
  const r1=await f.lote(a,[primeira]);
  assert.equal(r1.resultados[0].status,'ok'); assert.equal(r1.resultados[0].version,1);
  // reenvio da MESMA operação (rede caiu antes da resposta): não grava duas vezes
  const rep=await f.lote(a,[primeira]);
  assert.equal(rep.resultados[0].status,'duplicado'); assert.equal(rep.resultados[0].version,1);
  // o outro aparelho recebe a mudança
  const m=await f.mudancas(b);
  assert.equal(m.docs.length,1); assert.equal(m.docs[0].data.filaPosicao,1); assert.equal(m.docs[0].version,1);
  // concorrência: os dois editam a partir da versão 1; só o primeiro vence
  const [ga,gb]=await Promise.all([
    f.lote(a,[op('fila_2026-12-18','v1',{veiculoId:'v1',filaPosicao:3},1)]),
    f.lote(b,[op('fila_2026-12-18','v1',{veiculoId:'v1',filaPosicao:2},1)]),
  ]);
  const st=[ga.resultados[0].status,gb.resultados[0].status].sort();
  assert.deepEqual(st,['conflito','ok']);
  const conflito=[ga,gb].find(x=>x.resultados[0].status==='conflito').resultados[0];
  assert.equal(conflito.version,2,'o conflito informa a versão atual');
  // mudanças incrementais a partir do cursor
  const m2=await f.mudancas(b,m.cursor);
  assert.equal(m2.docs.length,1); assert.equal(m2.docs[0].version,2);
  // exclusão também sincroniza
  assert.equal((await f.lote(b,[op('fila_2026-12-18','v1',null,2)])).resultados[0].status,'ok');
  const m3=await f.mudancas(a,m2.cursor);
  assert.equal(m3.docs[0].deleted,true);
  // histórico auditável
  const hist=await (await f.req('/dados/historico?col=fila_2026-12-18&id=v1',a)).json();
  assert.deepEqual(hist.map(h=>[h.version,h.op]),[[3,'excluir'],[2,'gravar'],[1,'gravar']]);
  assert.ok(hist.every(h=>h.by==='ops'&&h.role==='operacao'));
  assert.equal((await f.req('/dados/historico?col=fila_2026-12-18&id=v1',(await f.login('fis')).token)).status,403);
});

test('CMD005-F isolamento entre cooperativas e permissões por papel',async t=>{
  const f=fixture(t);
  const ops=(await f.login('ops')).token, opsB=(await f.login('opsB')).token, pres=(await f.login('pres')).token;
  const fis=(await f.login('fis')).token, mot=(await f.login('mot')).token, tv=(await f.login('tv')).token;
  await f.lote(ops,[op('veiculos','v1',{prefixo:'001'}),op('pessoas','m1',{nome:'Motorista Um',tipo:'Motorista',doc:'000',telefone:'71'})]);
  await f.lote(pres,[op('financeiro','f1',{valor:800})]);
  // outra cooperativa não vê nada da primeira
  assert.deepEqual((await f.mudancas(opsB)).docs,[]);
  // e o mesmo id lá é outro documento (versão começa do zero)
  assert.equal((await f.lote(opsB,[op('veiculos','v1',{prefixo:'999'})])).resultados[0].version,1);
  assert.equal((await f.mudancas(ops)).docs.find(d=>d.col==='veiculos').data.prefixo,'001');
  // escrita negada fora da matriz
  assert.equal((await f.lote(ops,[op('financeiro','f2',{valor:1})])).resultados[0].status,'negado');
  assert.equal((await f.lote(mot,[op('fila_2026-12-18','v1',{})])).resultados[0].status,'negado');
  assert.equal((await f.lote(fis,[op('veiculos','v2',{})])).resultados[0].status,'negado');
  // leitura restrita: fiscal não lê financeiro; motorista e TV só veem o nome das pessoas
  assert.ok(!(await f.mudancas(fis)).docs.some(d=>d.col==='financeiro'));
  for(const tk of [mot,tv]){
    const p=(await f.mudancas(tk)).docs.find(d=>d.col==='pessoas').data;
    assert.deepEqual(Object.keys(p).sort(),['id','nome','situacao','tipo'].filter(k=>k in p).sort());
    assert.equal(p.doc,undefined); assert.equal(p.telefone,undefined);
  }
  // auditoria é só inclusão
  await f.lote(ops,[op('auditlog','a1',{acao:'x'})]);
  assert.equal((await f.lote(ops,[op('auditlog','a1',{acao:'y'},1)])).resultados[0].status,'negado');
  // coleção fora da lista e documento inválido
  assert.equal((await f.lote(ops,[op('telemetria_live','x',{})])).resultados[0].status,'invalido');
  assert.equal((await f.lote(ops,[op('veiculos','../x',{})])).resultados[0].status,'invalido');
  assert.equal((await f.req('/dados/lote',ops,{ops:[]})).status,400);
});

test('CMD005-F credencial do painel TV: criar, usar só leitura, revogar e vencer',async t=>{
  const f=fixture(t);
  const ops=(await f.login('ops')).token, fis=(await f.login('fis')).token, opsB=(await f.login('opsB')).token;
  assert.equal((await f.req('/tv/dispositivos',fis,{name:'TV',dias:30})).status,403);
  assert.equal((await f.req('/tv/dispositivos',ops,{name:'TV',dias:0})).status,400);
  const criado=await (await f.req('/tv/dispositivos',ops,{name:'TV recepção',dias:30})).json();
  assert.match(criado.token,/^tvd_[a-f0-9]{64}$/);
  assert.equal(f.db.prepare('SELECT count(*) n FROM tv_devices WHERE digest=?').get(criado.token).n,0,'token nunca é guardado em claro');
  await f.lote(ops,[op('veiculos','v1',{prefixo:'001'})]);
  // a TV lê frota, dados e sessão, mas não grava nada
  const sessao=await (await f.req('/sessao',criado.token)).json();
  assert.deepEqual([sessao.role,sessao.tenant,sessao.dispositivo.nome],['tv','a','TV recepção']);
  assert.equal((await f.req('/frota',criado.token)).status,200);
  assert.equal((await f.mudancas(criado.token)).docs.length,1);
  assert.equal((await f.req('/dados/lote',criado.token,{ops:[op('veiculos','v9',{})]})).status,403);
  assert.equal((await f.req('/logout',criado.token,{})).status,403);
  assert.equal((await f.req('/tv/dispositivos',criado.token)).status,403);
  // continua válida depois de 8 h (sessão comum venceria) e durante o expediente
  f.advance(20*3600000);
  assert.equal((await f.req('/sessao',criado.token)).status,200);
  assert.equal((await f.req('/sessao',ops)).status,401,'a sessão comum de 8 h venceu; a da TV não');
  const ops2=(await f.login('ops')).token, opsB2=(await f.login('opsB')).token;
  // outra cooperativa não vê nem revoga
  assert.deepEqual(await (await f.req('/tv/dispositivos',opsB2)).json(),[]);
  assert.equal((await f.req('/tv/dispositivos/revogar',opsB2,{id:criado.id})).status,404);
  const lista=await (await f.req('/tv/dispositivos',ops2)).json();
  assert.equal(lista[0].ativo,true); assert.ok(lista[0].lastSeen);
  // revogação vale na hora
  assert.equal((await f.req('/tv/dispositivos/revogar',ops2,{id:criado.id})).status,200);
  assert.equal((await f.req('/sessao',criado.token)).status,401);
  // validade configurável: vence sozinha
  const curto=await (await f.req('/tv/dispositivos',ops2,{name:'TV 2',dias:1})).json();
  assert.equal((await f.req('/sessao',curto.token)).status,200);
  f.advance(86400000+1);
  assert.equal((await f.req('/sessao',curto.token)).status,401);
});

test('CMD005-F filtro por coleção respeita a leitura do papel',async t=>{
  const f=fixture(t);
  const ops=await f.login('ops'), fis=await f.login('fis');
  await f.lote(ops.token,[op('veiculos','V1',{id:'V1'})]);
  const r=await (await f.req('/dados/mudancas?desde=0&col=veiculos',fis.token)).json();
  assert.deepEqual(r.docs.map(d=>d.id),['V1']);
  assert.equal((await f.req('/dados/mudancas?desde=0&col=financeiro',fis.token)).status,403);
  assert.equal((await f.req('/dados/mudancas?desde=0&col=telemetria_live',ops.token)).status,400);
});

test('CMD005-F cadastro base do piloto é idempotente e não sobrescreve alterações',async t=>{
  const { execFileSync }=await import('node:child_process');
  const { mkdtempSync }=await import('node:fs');
  const { tmpdir }=await import('node:os');
  const dir=mkdtempSync(tmpdir().replace(/\\/g,'/')+'/coop-');
  const arq=dir+'/c.sql';
  execFileSync(process.execPath,[new URL('../cloudflare/cadastro-piloto.mjs',import.meta.url).pathname.replace(/^\/([A-Z]:)/,'$1'),arq]);
  const db=new DatabaseSync(':memory:'); t.after(()=>db.close());
  for(const n of ['0001_piloto.sql','0002_ocorrencias.sql','0003_sincronizacao.sql'])db.exec(mig(n));
  const sql=readFileSync(arq,'utf8');
  db.exec(sql); assert.equal(db.prepare('SELECT count(*) n FROM sync_docs').get().n,0,'sem o tenant nada é criado');
  db.exec("INSERT INTO tenants VALUES('piloto-coop')");
  db.exec(sql); db.exec(sql);
  assert.equal(db.prepare('SELECT count(*) n FROM sync_docs').get().n,16);
  assert.equal(db.prepare('SELECT count(*) n FROM sync_log').get().n,16);
  db.exec("UPDATE sync_docs SET data='x',version=2 WHERE col='veiculos' AND id='PILOTO-01'");
  db.exec(sql);
  assert.equal(db.prepare("SELECT data FROM sync_docs WHERE id='PILOTO-01'").get().data,'x');
  assert.ok(!/cpf|telefone":"\d/i.test(sql.replace(/"telefone":""/g,'')),'sem dado pessoal');
});

// CMD005-G — isolamento entre proprietários da MESMA cooperativa, no servidor.
async function duasFrotas(t){
  const f=fixture(t), ops=(await f.login('ops')).token, pres=(await f.login('pres')).token, dono=(await f.login('dono')).token;
  const r=await f.lote(ops,[
    op('veiculos','v1',{prefixo:'1',proprietarioId:'dono'}),op('veiculos','v2',{prefixo:'2',proprietarioId:'outro'}),
    op('veiculos','v3',{prefixo:'3',proprietarioId:'outro',responsavelId:'dono'}),
    op('pessoas','dono',{nome:'Dono',tipo:'Proprietário',telefone:'tel-dono'}),op('pessoas','outro',{nome:'Outro',tipo:'Proprietário',telefone:'tel-outro',documento:'doc-outro'}),
    op('fila_2026-12-18','f1',{veiculoId:'v1'}),op('fila_2026-12-18','f2',{veiculoId:'v2'}),
    op('penalidades','p1',{veiculoId:'v1'}),op('penalidades','p2',{veiculoId:'v2'}),
    op('cooperativa','coop',{nome:'Coop',caixa:'saldo-coop'}),op('rotas','r1',{nome:'Rota'}),
  ]);
  assert.ok(r.resultados.every(x=>x.status==='ok'));
  await f.lote(pres,[op('cobrancas','c1',{cooperadoId:'dono',valor:1}),op('cobrancas','c2',{cooperadoId:'outro',valor:2})]);
  return {f,ops,dono};
}
const ids=(m,col)=>m.docs.filter(d=>d.col===col&&!d.deleted).map(d=>d.id).sort().join();

test('CMD005-G proprietário recebe do servidor só a própria frota',async t=>{
  const {f,dono,ops}=await duasFrotas(t), m=await f.mudancas(dono);
  assert.equal(ids(m,'veiculos'),'v1,v3'); assert.equal(ids(m,'fila_2026-12-18'),'f1'); assert.equal(ids(m,'penalidades'),'p1');
  assert.ok(!ids(m,'cobrancas').includes('c2')); assert.equal(ids(m,'rotas'),'r1');
  const texto=JSON.stringify(m); for(const x of ['tel-outro','doc-outro','saldo-coop']) assert.ok(!texto.includes(x),x);
  assert.ok(texto.includes('tel-dono'),'vê o próprio telefone');
  assert.ok(!m.docs.some(d=>d.id==='v2'),'nem a existência do veículo alheio');
  assert.equal(ids(await f.mudancas(ops),'veiculos'),'v1,v2,v3','a Operação continua vendo tudo');
  const col=await (await f.req('/dados/mudancas?desde=0&col=veiculos',dono)).json();
  assert.equal(ids(col,'veiculos'),'v1,v3');
});

test('CMD005-G proprietário não grava em veículo alheio',async t=>{
  const {f,dono}=await duasFrotas(t);
  const st=async o=>(await f.lote(dono,[o])).resultados[0].status;
  assert.equal(await st(op('turnosCondutor','t1',{veiculoId:'v1',motoristaId:'m'})),'ok');
  assert.equal(await st(op('turnosCondutor','t2',{veiculoId:'v2',motoristaId:'m'})),'negado');
  assert.equal(await st(op('turnosCondutor','t1',{veiculoId:'v2',motoristaId:'m'},1)),'negado');
  assert.equal(await st(op('contestacoes','k1',{penalidadeId:'p1',solicitanteId:'dono'})),'ok');
  assert.equal(await st(op('contestacoes','k2',{penalidadeId:'p2',solicitanteId:'dono'})),'negado');
  assert.equal(await st(op('contestacoes','k3',{penalidadeId:'p1',solicitanteId:'outro'})),'negado');
});

test('CMD005-G veículo transferido sai da réplica do dono anterior',async t=>{
  const {f,ops,dono}=await duasFrotas(t), m=await f.mudancas(dono);
  await f.lote(ops,[op('veiculos','v1',{prefixo:'1',proprietarioId:'outro',nota:'sigilo'},1),op('veiculos','v2',{prefixo:'2',proprietarioId:'outro',x:1},1)]);
  const n=await f.mudancas(dono,m.cursor), v=n.docs.filter(d=>d.col==='veiculos');
  assert.deepEqual(v.map(d=>[d.id,d.deleted,d.data]),[['v1',true,null]]);
  assert.ok(!JSON.stringify(n).includes('sigilo'));
});
