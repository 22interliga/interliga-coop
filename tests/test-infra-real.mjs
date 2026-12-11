import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createPilot } from '../infra-real/server.mjs';

test('piloto: dono autoriza, GPS é idempotente e consultas/stream respeitam perfis e cooperativas',async t=>{
  let time=Date.parse('2026-12-11T17:00:00Z');
  const pilot=createPilot({now:()=>time});
  const password='senha exclusiva de teste';
  for(const [name,tenant,role] of [
    ['ana','coop-a','motorista'],['rui','coop-a','motorista'],['dono','coop-a','proprietario'],
    ['outrodono','coop-a','proprietario'],['presidente','coop-a','presidente'],['fiscal','coop-a','fiscal'],
    ['operacao','coop-a','operacao'],['tv','coop-a','tv'],['outro','coop-b','tv'],
  ])pilot.addUser({name,tenant,role,password});
  pilot.addVehicle('coop-a','001','dono');
  await new Promise(resolve=>pilot.server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{pilot.server.closeAllConnections();pilot.server.close();});
  const base='http://127.0.0.1:'+pilot.server.address().port;
  async function req(path,{token,data,signal}={}){
    const headers=token?{Authorization:'Bearer '+token}:{};
    if(data)headers['Content-Type']='application/json';
    return fetch(base+path,{method:data?'POST':'GET',headers,body:data?JSON.stringify(data):undefined,signal});
  }
  async function login(name){
    const r=await req('/login',{data:{name,password}});
    assert.equal(r.status,200);
    return (await r.json()).token;
  }
  const [driver,otherDriver,owner,otherOwner,chair,fiscal,ops,tv,otherTenant]=await Promise.all(
    ['ana','rui','dono','outrodono','presidente','fiscal','operacao','tv','outro'].map(login));
  const spec={vehicle:'001',driver:'ana',start:time-10000,end:time+180000};
  assert.equal((await req('/turnos',{token:ops,data:spec})).status,403);
  assert.equal((await req('/turnos',{token:otherOwner,data:spec})).status,400);
  const schedule=await req('/turnos',{token:owner,data:spec});
  assert.equal(schedule.status,201);
  assert.equal((await req('/turnos',{token:owner,data:spec})).status,400);
  const shift=(await (await req('/turno',{token:driver})).json()).id;
  const sample={shift,id:randomUUID(),captured:time,lat:-12.66,lon:-38.54,accuracy:6};
  assert.equal((await req('/gps',{token:otherDriver,data:sample})).status,403);
  assert.equal((await req('/gps',{token:driver,data:{...sample,captured:time-60000}})).status,403);
  const abort=new AbortController();
  const response=await req('/stream',{token:tv,signal:abort.signal});
  const stream=response.body.pipeThrough(new TextDecoderStream()).getReader();
  assert.match((await stream.read()).value,/\[\]/);
  const first=await req('/gps',{token:driver,data:sample});
  assert.deepEqual(await first.json(),{ok:true,duplicate:false});
  assert.match((await stream.read()).value,/"vehicle":"001"/);
  assert.deepEqual(await (await req('/gps',{token:driver,data:sample})).json(),{ok:true,duplicate:true});
  abort.abort();
  const get=async token=>(await req('/posicoes',{token})).json();
  for(const token of [driver,owner,chair,fiscal,ops,tv]) assert.equal((await get(token))[0].fresh,true);
  for(const token of [otherOwner,otherDriver,otherTenant]) assert.deepEqual(await get(token),[]);
  assert.equal((await req('/posicoes')).status,401);
  time+=70000;
  assert.equal((await get(tv))[0].fresh,false);
  time=spec.end;
  assert.equal(await (await req('/turno',{token:driver})).json(),null);
  assert.equal((await req('/gps',{token:driver,data:{...sample,id:randomUUID(),captured:time}})).status,403);
  const next=await (await req('/turnos',{token:owner,data:{
    ...spec,start:time,end:time+180000,direction:'volta',expected:time+60000,nearLat:-12.66,nearLon:-38.54,
  }})).json();
  assert.equal((await (await req('/turno',{token:driver})).json()).nearLat,-12.66);
  const state=async token=>(await req('/frota',{token})).json();
  assert.equal((await state(tv))[0].status,'sem-sinal');
  assert.equal((await state(tv))[0].direction,'volta');
  assert.equal((await req('/viagem',{token:owner,data:{id:next.id,action:'iniciar'}})).status,403);
  assert.equal((await req('/viagem',{token:ops,data:{id:next.id,action:'iniciar'}})).status,200);
  const nova={...sample,shift:next.id,id:randomUUID(),captured:time,speed:7};
  assert.equal((await req('/gps',{token:driver,data:nova})).status,200);
  assert.equal((await state(tv))[0].status,'em-movimento');
  time+=61000;
  assert.equal((await req('/gps',{token:driver,data:{...nova,id:randomUUID(),captured:time,speed:0}})).status,200);
  const [atrasado]=await state(tv);
  assert.equal(atrasado.status,'atrasado');
  assert.equal(atrasado.tripStart,next.start);
  assert.deepEqual(await state(otherTenant),[]);
  assert.equal((await req('/turnos/encerrar',{token:otherOwner,data:{id:next.id}})).status,403);
  assert.equal((await req('/turnos/encerrar',{token:owner,data:{id:next.id}})).status,200);
  assert.equal((await (await req('/turno/status?id='+next.id,{token:driver})).json()).active,false);
  assert.equal((await req('/gps',{token:driver,data:{...nova,id:randomUUID(),captured:time}})).status,403);
  assert.equal((await state(tv))[0].status,'fora-de-turno');
  const page=await req('/presidente.html');
  assert.match(await page.text(),/Painel presidencial/);
  assert.equal((await req('/frota')).status,401);
});

test('rotas comerciais entregam a interface real sem carregar a base demonstrativa',async t=>{
  const pilot=createPilot();
  await new Promise(resolve=>pilot.server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{pilot.server.closeAllConnections();pilot.server.close();});
  const base='http://127.0.0.1:'+pilot.server.address().port;
  for(const [page,role] of [
    ['motorista','motorista'],['proprietario','proprietario'],['fiscal','fiscal'],
    ['operacao','operacao'],['presidente','presidente'],['painel-tv','tv'],
  ]){
    const response=await fetch(base+'/'+page+'.html');
    assert.equal(response.status,200);
    const html=await response.text();
    assert.match(html,new RegExp('data-role="'+role+'"'));
    assert.match(html,/painel-gps\.js/);
    assert.doesNotMatch(html,/simulador\.js|config\.js|db\.js/);
  }
  const script=await fetch(base+'/painel-gps.js');
  assert.equal(script.status,200);
  assert.match(script.headers.get('content-type'),/javascript/);
  assert.equal((await fetch(base+'/stream?frota=1')).status,401);
});
