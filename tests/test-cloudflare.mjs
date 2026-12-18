import { DatabaseSync } from 'node:sqlite';
import { createHash,randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { route,purge } from '../cloudflare/worker.mjs';

function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(readFileSync(new URL('../cloudflare/migrations/0001_piloto.sql',import.meta.url),'utf8'));
  db.exec(readFileSync(new URL('../cloudflare/migrations/0002_ocorrencias.sql',import.meta.url),'utf8'));
  const dbAdapter={
    prepare(sql){return {bind(...args){return {
      first:async()=>db.prepare(sql).get(...args)||null,
      all:async()=>({results:db.prepare(sql).all(...args)}),
      run:async()=>({meta:db.prepare(sql).run(...args)}),
    };}};},
    batch:commands=>Promise.all(commands.map(q=>q.run())),
  };
  const limiter={limit:async()=>({success:true})};
  // CMD004-E (correção): os assets agora são a interface comercial completa
  // (cloudflare/prepare.mjs), não mais um único painel.gps.html templado.
  // Este mock simula um ASSETS real: só responde 200 para páginas que
  // existem de fato; qualquer outro caminho (ex.: /frota, /turno) precisa
  // cair na lógica autenticada abaixo, nunca ser "servido" como arquivo.
  const paginasReais=['/login.html','/index.html','/motorista.html','/proprietario.html',
    '/fiscal.html','/operacao.html','/presidente.html','/painel-tv.html'];
  const env={DB:dbAdapter,RETENTION_HOURS:'1',LOGIN_LIMIT:limiter,API_LIMIT:limiter,
    ASSETS:{fetch:async u=>paginasReais.includes(u.pathname)
      ? new Response('<html data-pagina="'+u.pathname+'"></html>',{headers:{'Content-Type':'text/html; charset=utf-8'}})
      : new Response('não encontrado',{status:404})}};
  const password='ef'.repeat(24);
  db.exec("INSERT INTO tenants VALUES('a'),('b')");
  for(const [name,tenant,role] of [['dono','a','proprietario'],['mot','a','motorista'],['peer','a','motorista'],['ops','a','operacao'],['fiscal','a','fiscal'],['tv','a','tv'],['outro','b','tv']]){
    const digest=createHash('sha256').update(name+'\0'+password).digest('hex');
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(name,tenant,role,digest);
  }
  db.exec("INSERT INTO vehicles(tenant,id,owner,slot) VALUES('a','001','dono',1)");
  let time=Date.parse('2026-12-11T17:00:00Z');
  const req=(path,token,data)=>route(new Request('https://fixture.test'+path,{
    method:data?'POST':'GET',headers:token?{Authorization:'Bearer '+token}:{},body:data?JSON.stringify(data):undefined,
  }),env,time);
  const login=async name=>(await (await req('/login',null,{name,password})).json()).token;
  return {db,env,req,login,now:()=>time,advance:ms=>time+=ms};
}

test('Worker: inicia turno, recebe GPS, limita acesso e encerra pelo backend',async t=>{
  const f=fixture(t);
  const [owner,driver,ops,tv,other]=await Promise.all(['dono','mot','ops','tv','outro'].map(f.login));
  const spec={vehicle:'001',driver:'mot',start:f.now()-1000,end:f.now()+120000,direction:'volta',expected:f.now()+60000};
  assert.equal((await f.req('/turnos',tv,spec)).status,403);
  const shift=await (await f.req('/turnos',owner,spec)).json();
  assert.equal((await f.req('/turnos',owner,spec)).status,409);
  assert.equal((await f.req('/viagem',ops,{id:shift.id,action:'iniciar'})).status,200);
  const point={shift:shift.id,id:randomUUID(),captured:f.now(),lat:-12,lon:-38,accuracy:3,speed:3};
  assert.equal((await f.req('/gps',driver,point)).status,200);
  assert.equal((await (await f.req('/gps',driver,point)).json()).duplicate,true);
  const [vehicle]=await (await f.req('/frota',tv)).json();
  assert.equal(vehicle.direction,'volta');
  assert.equal(vehicle.status,'em-movimento');
  assert.deepEqual(await (await f.req('/frota',other)).json(),[]);
  assert.equal((await f.req('/cotas',tv)).status,403);
  assert.equal((await (await f.req('/cotas',ops)).json()).veiculos[0].samples,1);
  assert.equal((await f.req('/viagem',ops,{id:shift.id,action:'concluir'})).status,200);
  assert.equal((await f.req('/turnos/encerrar',owner,{id:shift.id})).status,200);
  assert.equal((await (await f.req('/turno/status?id='+shift.id,driver)).json()).active,false);
  assert.equal((await f.req('/gps',driver,{...point,id:randomUUID()})).status,403);
});

test('ocorrências: reenvio único, mesmo trecho, resolução auditada e isolamento',async t=>{
  const f=fixture(t);
  f.db.exec("INSERT INTO vehicles(tenant,id,owner,slot) VALUES('a','002','dono',2)");
  const [owner,driver,peer,fiscal,other]=await Promise.all(['dono','mot','peer','fiscal','outro'].map(f.login));
  const base={start:f.now()-1000,end:f.now()+120000,direction:'ida'};
  const s=(await (await f.req('/turnos',owner,{...base,vehicle:'001',driver:'mot'})).json()).id;
  const p=(await (await f.req('/turnos',owner,{...base,vehicle:'002',driver:'peer'})).json()).id;
  const coords={lat:-12,lon:-38,accuracy:4,captured:f.now()};
  await f.req('/gps',peer,{...coords,id:randomUUID(),shift:p});
  const data={...coords,id:randomUUID(),shift:s,kind:'congestionamento',note:'Trânsito parado'};
  assert.equal((await f.req('/ocorrencias',driver,data)).status,201);
  assert.equal((await (await f.req('/ocorrencias',driver,data)).json()).duplicate,true);
  assert.deepEqual(await (await f.req('/ocorrencias',other)).json(),[]);
  const alert=(await (await f.req('/ocorrencias',peer)).json())[0];
  assert.equal(alert.compartilhada,true);
  assert.equal(alert.lat,undefined);
  assert.equal((await f.req('/ocorrencias/confirmar',driver,{id:data.id})).status,403);
  assert.equal((await f.req('/ocorrencias/confirmar',peer,{id:data.id})).status,200);
  assert.equal((await (await f.req('/ocorrencias/confirmar',peer,{id:data.id})).json()).duplicate,true);
  const check=(await (await f.req('/ocorrencias?veiculo=001&sentido=ida',fiscal)).json())[0];
  assert.equal(check.confirmations,1);
  assert.equal(check.review,1);
  f.advance(60000);
  const end={id:data.id,key:randomUUID(),note:'Trânsito normalizado'};
  assert.equal((await f.req('/ocorrencias/normalizar',fiscal,end)).status,200);
  assert.equal((await (await f.req('/ocorrencias/normalizar',fiscal,end)).json()).duplicate,true);
  const resolved=(await (await f.req('/ocorrencias',fiscal)).json())[0];
  assert.equal(resolved.resolved-resolved.captured,60000);
  assert.equal(resolved.resolvedBy,'fiscal');
  assert.equal(resolved.review,1);
});

test('Worker: teto de três slots e 3.000 amostras únicas por veículo/dia, retenção e interface isolada',async t=>{
  const f=fixture(t);
  f.db.exec("INSERT INTO vehicles(tenant,id,owner,slot) VALUES('a','002','dono',2),('a','003','dono',3)");
  assert.throws(()=>f.db.exec("INSERT INTO vehicles(tenant,id,owner,slot) VALUES('a','004','dono',4)"));
  const [owner,driver,ops]=await Promise.all(['dono','mot','ops'].map(f.login));
  const s=(await (await f.req('/turnos',owner,{vehicle:'001',driver:'mot',start:f.now()-1000,end:f.now()+120000})).json()).id;
  const point={shift:s,id:randomUUID(),captured:f.now(),lat:-12,lon:-38,accuracy:3};
  f.db.exec("INSERT INTO budget VALUES('2026-12-11',1,2999)");
  assert.equal((await f.req('/gps',driver,point)).status,200);
  assert.equal((await f.req('/gps',driver,{...point,id:randomUUID()})).status,429);
  assert.equal((await (await f.req('/gps',driver,point)).json()).duplicate,true);
  const quota=await (await f.req('/cotas',ops)).json();
  assert.equal(quota.veiculos.find(v=>v.vehicle==='001').samples,3000);
  assert.equal(quota.retencaoHoras,1);
  f.advance(3600001);
  await purge(f.env,f.now());
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM samples').get().n,0);
  // CMD004-E (correção): a interface agora é a candidata comercial completa,
  // servida como arquivo real (sem mais o template @ROLE@/@TITLE@ de um
  // painel único) — a página pública abre sem autenticação (login acontece
  // dentro dela, via /login), mas uma rota de API sem arquivo correspondente
  // (como /frota) nunca deve ser "servida" como se fosse uma página.
  const presidenteResp=await f.req('/presidente.html');
  assert.equal(presidenteResp.status,200);
  assert.match(await presidenteResp.text(),/data-pagina="\/presidente\.html"/);
  assert.equal((await f.req('/frota')).status,401);
});

// CMD005-E (item 11) — a conta do painel TV é só de exibição: lê a frota e as
// ocorrências do próprio tenant, mas não cria turno, viagem nem ocorrência,
// não normaliza nem confirma ocorrência e não lê cotas.
test('CMD005-E: conta do painel TV é somente leitura e isolada por tenant',async t=>{
  const f=fixture(t);
  const [owner,tv,other]=await Promise.all(['dono','tv','outro'].map(f.login));
  const spec={vehicle:'001',driver:'mot',start:f.now()-1000,end:f.now()+120000,direction:'ida'};
  const shift=await (await f.req('/turnos',owner,spec)).json();
  assert.equal((await f.req('/frota',tv)).status,200);
  assert.equal((await (await f.req('/frota',tv)).json()).length,1);
  assert.deepEqual(await (await f.req('/frota',other)).json(),[]);
  assert.equal((await f.req('/ocorrencias',tv)).status,200);
  const id=randomUUID();
  for(const [path,data] of [
    ['/turnos',spec],['/turnos/encerrar',{id:shift.id}],['/viagem',{id:shift.id,action:'iniciar'}],
    ['/gps',{shift:shift.id,id,captured:f.now(),lat:-12,lon:-38,accuracy:3}],
    ['/ocorrencias',{id,shift:shift.id,kind:'outra',captured:f.now()}],
    ['/ocorrencias/normalizar',{id,key:randomUUID()}],['/ocorrencias/confirmar',{id}],
  ]) assert.equal((await f.req(path,tv,data)).status,403,path);
  assert.equal((await f.req('/cotas',tv)).status,403);
});
