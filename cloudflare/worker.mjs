import { ocorrencias } from './ocorrencias.mjs';
import { dados, dispositivosTv, autenticarDispositivo, TOKEN_TV } from './sincronizacao.mjs';

const dayMs = 86400000;
const utcDay = t => new Date(t).toISOString().slice(0,10);
const hex = bytes => Array.from(new Uint8Array(bytes), n=>n.toString(16).padStart(2,'0')).join('');
const sha = async value => hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
const json = (data,status=200) => Response.json(data,{status,headers:{
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
}});
const error = (message,status) => json({error:message},status);
const privateHeaders = {
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
  /* CMD004-E (correção): o 403 "Access blocked" nos tiles do OpenStreetMap
     não era um bloqueio arbitrário — a política oficial de uso dos tiles
     (wiki.openstreetmap.org/wiki/Tile_usage_policy) bane automaticamente
     quem não envia Referer. 'Referrer-Policy: no-referrer' (usado só nas
     respostas JSON da API, onde não há tiles) suprimia esse cabeçalho em
     toda a página; aqui ele é relaxado para strict-origin-when-cross-origin,
     que ainda não revela caminho nem parâmetros, só a origem do site — o
     suficiente para a OSM identificar o site, como a própria política pede,
     sem contornar o bloqueio nem expor dado algum do usuário. A atribuição
     "© OpenStreetMap" já está no mapa (mapa.js), satisfazendo o resto da
     política. Leaflet vem de um CDN e os tiles vêm em subdomínios a/b/c —
     por isso script-src/style-src precisam do unpkg.com e img-src precisa
     do curinga de subdomínio. connect-src fica restrito à própria origem: o
     frontend nunca fala com outro servidor além deste Worker. */
  'Referrer-Policy':'strict-origin-when-cross-origin',
  'Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline' https://unpkg.com; style-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data: https://unpkg.com https://*.tile.openstreetmap.org; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
};
const retention = env => Math.max(1,Math.min(24,Number(env.RETENTION_HOURS)||24))*3600000;
const validNumber = (x,max) => Number.isFinite(x)&&Math.abs(x)<=max;
const quotaResponse = () => error('Limite gratuito de GPS atingido para este veículo.',429);

async function input(request,limite=8192){
  const decoder=new TextDecoder();
  let bytes=0, raw='';
  if(!request.body) return {};
  for await(const chunk of request.body){
    bytes+=chunk.length;
    if(bytes>limite)throw new Error('Corpo excede o limite.');
    raw+=decoder.decode(chunk,{stream:true});
  }
  return JSON.parse(raw+decoder.decode());
}

export async function route(request,env,now=Date.now()){
  const url=new URL(request.url),path=url.pathname,method=request.method;
  const query=(sql,...params)=>env.DB.prepare(sql).bind(...params);
  /* CMD004-E (correção): antes só existia o painel-gps.html mínimo,
     templado por "papel" na própria URL. Agora os assets são a interface
     comercial completa (ver cloudflare/prepare.mjs) — cada arquivo é servido
     como está, igual à candidata já aprovada, só com o cabeçalho privado por
     cima. Rotas que não existem como arquivo (ex.: /frota, /turno) caem
     direto para a lógica autenticada abaixo. */
  if(method==='GET'){
    const alvo=path==='/'?'/login.html':path;
    const asset=await env.ASSETS.fetch(new URL(alvo,url));
    if(asset.ok){
      const tipo=asset.headers.get('Content-Type');
      return new Response(asset.body,{headers:{...privateHeaders,...(tipo?{'Content-Type':tipo}:{})}});
    }
  }
  const ip=request.headers.get('CF-Connecting-IP')||'local';
  if(path==='/login'&&method==='POST'){
    if(!(await env.LOGIN_LIMIT.limit({key:ip})).success)return error('Aguarde antes de tentar novamente.',429);
    const data=await input(request);
    if(typeof data.name!=='string'||typeof data.password!=='string'||!/^[a-f0-9]{48}$/.test(data.password))
      return error('Credenciais inválidas.',401);
    const u=await query('SELECT name,tenant,role,digest FROM users WHERE name=?',data.name).first();
    const hash=await sha(data.name+'\0'+data.password);
    if(!u||u.digest!==hash)return error('Credenciais inválidas.',401);
    const token=hex(crypto.getRandomValues(new Uint8Array(32)));
    const expiry=now+8*3600000;
    await query('INSERT INTO sessions VALUES(?,?,?)',await sha(token),u.name,expiry).run();
    return json({token,role:u.role,exp:expiry,tenant:u.tenant});
  }
  const auth=request.headers.get('Authorization')||'';
  const bearer=auth.startsWith('Bearer ')?auth.slice(7):'';
  let u, digest;
  if(TOKEN_TV.test(bearer)){
    // CMD005-F: credencial exclusiva de aparelho do painel TV — somente
    // leitura, revogável, validade configurável (ver sincronizacao.mjs).
    digest=await sha(bearer);
    if(!(await env.API_LIMIT.limit({key:digest})).success)return error('Frequência máxima excedida. Tente novamente.',429);
    u=await autenticarDispositivo(bearer,{query,now,sha});
    if(!u)return error('Credencial do painel TV inválida, vencida ou revogada.',401);
    if(method!=='GET')return error('Credencial do painel TV é somente leitura.',403);
  }else{
    if(!/^[a-f0-9]{64}$/.test(bearer))return error('Sessão inválida ou vencida.',401);
    digest=await sha(bearer);
    if(!(await env.API_LIMIT.limit({key:digest})).success)return error('Frequência máxima excedida. Tente novamente.',429);
    u=await query('SELECT u.name,u.tenant,u.role FROM sessions s JOIN users u ON u.name=s.name WHERE s.digest=? AND s.expiry>?',digest,now).first();
    if(!u)return error('Sessão inválida ou vencida.',401);
  }
  if(path==='/sessao'&&method==='GET')
    return json({name:u.name,tenant:u.tenant,role:u.role,dispositivo:u.device?{id:u.device,nome:u.deviceName}:null});
  if(path.startsWith('/dados/'))
    return dados({path,method,url,u,query,batch:cmds=>env.DB.batch(cmds),now,input:()=>input(request,512*1024),json,error});
  if(path.startsWith('/tv/dispositivos'))
    return dispositivosTv({path,method,u,query,now,input:()=>input(request),json,error,hex,sha});
  if(['/ocorrencias','/ocorrencias/normalizar','/ocorrencias/confirmar'].includes(path))
    return ocorrencias({path,method,url,u,query,now,input:()=>input(request),json,error});
  if(path==='/logout'&&method==='POST'){
    await query('DELETE FROM sessions WHERE digest=?',digest).run();return json({ok:true});
  }
  if(path==='/turno'&&method==='GET'&&u.role==='motorista'){
    return json(await query('SELECT id,vehicle,start,end,nearLat,nearLon FROM shifts WHERE tenant=? AND driver=? AND start<=? AND min(end,coalesce(ended,end))>?',u.tenant,u.name,now,now).first());
  }
  if(path==='/turno/status'&&method==='GET'&&u.role==='motorista'){
    const s=await query('SELECT start,end,ended FROM shifts WHERE id=? AND tenant=? AND driver=?',url.searchParams.get('id')||'',u.tenant,u.name).first();
    return s?json({active:s.start<=now&&now<Math.min(s.end,s.ended??s.end)}):error('Turno não localizado.',404);
  }
  if(path==='/turnos'&&method==='POST'&&u.role==='proprietario'){
    const p=await input(request);
    if(!Number.isSafeInteger(p.start)||!Number.isSafeInteger(p.end)||p.end<=p.start||p.end-p.start>8*3600000)
      return error('Informe um turno válido de até oito horas.',400);
    const id=crypto.randomUUID(),vehicle=String(p.vehicle||''),driver=String(p.driver||'');
    const direction=['ida','volta'].includes(p.direction)?p.direction:null;
    const expected=Number.isSafeInteger(p.expected)&&p.expected>p.start&&p.expected<=p.end?p.expected:null;
    const near=validNumber(p.nearLat,90)&&validNumber(p.nearLon,180);
    const ins=await query(`INSERT INTO shifts(id,tenant,vehicle,driver,start,end,direction,expected,nearLat,nearLon)
      SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM vehicles WHERE tenant=? AND id=? AND owner=? AND available=1)
      AND EXISTS(SELECT 1 FROM users WHERE tenant=? AND name=? AND role='motorista')
      AND NOT EXISTS(SELECT 1 FROM shifts WHERE tenant=? AND (vehicle=? OR driver=?) AND start<? AND min(end,coalesce(ended,end))>?)`,
      id,u.tenant,vehicle,driver,p.start,p.end,direction,expected,near?p.nearLat:null,near?p.nearLon:null,
      u.tenant,vehicle,u.name,u.tenant,driver,u.tenant,vehicle,driver,p.end,p.start).run();
    return ins.meta.changes?json({id,vehicle,start:p.start,end:p.end},201):error('Vínculo inválido ou turno sobreposto.',409);
  }
  if(path==='/turnos/encerrar'&&method==='POST'&&['operacao','proprietario'].includes(u.role)){
    const p=await input(request);
    const res=await query(`UPDATE shifts SET ended=?,tripEnd=CASE WHEN tripStart IS NOT NULL THEN coalesce(tripEnd,?) ELSE NULL END
      WHERE id=? AND tenant=? AND ended IS NULL AND end>? AND
      (?='operacao' OR EXISTS(SELECT 1 FROM vehicles v WHERE v.tenant=shifts.tenant AND v.id=shifts.vehicle AND v.owner=?))`,
      now,now,String(p.id||''),u.tenant,now,u.role,u.name).run();
    return res.meta.changes?json({ok:true}):error('Turno indisponível neste acesso.',403);
  }
  if(path==='/viagem'&&method==='POST'&&u.role==='operacao'){
    const p=await input(request);
    const action=p.action==='iniciar'?'tripStart=? AND tripStart IS NULL':p.action==='concluir'?'tripEnd=? AND tripStart IS NOT NULL AND tripEnd IS NULL':null;
    if(!action)return error('Ação inválida.',400);
    const [set,condition]=action.split(' AND ',2);
    const ended=p.action==='concluir'?' AND tripEnd IS NULL':'';
    const res=await query(`UPDATE shifts SET ${set} WHERE id=? AND tenant=? AND start<=? AND min(end,coalesce(ended,end))>? AND ${condition}${ended}`,
      now,String(p.id||''),u.tenant,now,now).run();
    return res.meta.changes?json({ok:true}):error('A situação da viagem não permite esta ação.',409);
  }
  if(path==='/gps'&&method==='POST'&&u.role==='motorista'){
    const p=await input(request);
    if(!/^[0-9a-f-]{36}$/i.test(p.id||'')||!Number.isSafeInteger(p.captured)||!validNumber(p.lat,90)||!validNumber(p.lon,180)||
       !validNumber(p.accuracy,10000)||p.accuracy<0||!(p.speed==null||(validNumber(p.speed,100)&&p.speed>=0)))
      return error('Amostra inválida.',400);
    const s=await query(`SELECT s.*,v.slot FROM shifts s JOIN vehicles v ON v.tenant=s.tenant AND v.id=s.vehicle
      WHERE s.id=? AND s.tenant=? AND s.driver=? AND v.available=1`,String(p.shift||''),u.tenant,u.name).first();
    if(!s||p.captured<s.start||p.captured>=Math.min(s.end,s.ended??s.end)||p.captured>now+5000||now-p.captured>retention(env))
      return error('Amostra fora do turno autorizado.',403);
    try{
      const res=await query('INSERT OR IGNORE INTO samples VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
        p.id,s.id,u.tenant,s.vehicle,s.slot,utcDay(now),p.captured,now,p.lat,p.lon,p.accuracy,p.speed??null).run();
      return json({ok:true,duplicate:!res.meta.changes});
    }catch(e){if(String(e).includes('GPS_DAILY_LIMIT'))return quotaResponse();throw e;}
  }
  if(path==='/cotas'&&method==='GET'&&['operacao','presidente'].includes(u.role)){
    const rows=(await query(`SELECT v.id AS vehicle,coalesce(b.samples,0) AS samples FROM vehicles v
      LEFT JOIN budget b ON b.slot=v.slot AND b.utcDay=? WHERE v.tenant=?`,utcDay(now),u.tenant).all()).results;
    return json({utcDay:utcDay(now),limitePorVeiculo:3000,limiteVeiculos:3,retencaoHoras:retention(env)/3600000,veiculos:rows});
  }
  if(path==='/frota'&&method==='GET'){
    const rows=(await query(`SELECT v.id AS vehicle,v.available,s.id AS shift,s.driver,s.start,s.end,s.direction,s.expected,s.tripStart,s.tripEnd
      FROM vehicles v LEFT JOIN shifts s ON s.tenant=v.tenant AND s.vehicle=v.id AND s.start<=? AND min(s.end,coalesce(s.ended,s.end))>?
      WHERE v.tenant=? AND (?!='proprietario' OR v.owner=?) AND (?!='motorista' OR s.driver=?)`,
      now,now,u.tenant,u.role,u.name,u.role,u.name).all()).results;
    const result=await Promise.all(rows.map(async row=>{
      const p=await query(`SELECT p.shift,p.lat,p.lon,p.captured,p.received,p.accuracy,p.speed
        FROM samples p JOIN shifts s ON s.id=p.shift WHERE p.tenant=? AND p.vehicle=? AND p.received>=?
        AND (?!='motorista' OR s.driver=?) ORDER BY p.captured DESC LIMIT 1`,
        u.tenant,row.vehicle,now-retention(env),u.role,u.name).first();
      const fresh=Boolean(p&&p.shift===row.shift&&now-p.captured<=60000);
      const status=!row.available?'indisponivel':!row.shift?'fora-de-turno':!fresh||p.accuracy>50?'sem-sinal':
        row.expected&&row.tripStart&&!row.tripEnd&&now>row.expected?'atrasado':
        p.speed==null?'velocidade-indisponivel':p.speed>=1.5?'em-movimento':'parado';
      return {...row,status,position:p?{...p,fresh,source:'gps-real'}:null};
    }));
    return json(result);
  }
  return error('Ação indisponível neste acesso.',403);
}

export async function purge(env,now=Date.now()){
  await env.DB.batch([
    env.DB.prepare('DELETE FROM samples WHERE rowid IN (SELECT rowid FROM samples WHERE received<? LIMIT 500)').bind(now-retention(env)),
    env.DB.prepare('DELETE FROM sessions WHERE expiry<?').bind(now),
    env.DB.prepare('DELETE FROM budget WHERE utcDay<?').bind(utcDay(now-7*dayMs)),
  ]);
  await env.DB.prepare('UPDATE occurrences SET lat=NULL,lon=NULL,accuracy=NULL WHERE lat IS NOT NULL AND received<?')
    .bind(now-retention(env)).run();
}

export default {
  async fetch(request,env){
    try{return await route(request,env);}
    catch(errorValue){
      if(errorValue instanceof SyntaxError || errorValue.message==='Corpo excede o limite.')return error('Dados inválidos.',400);
      return error('Serviço temporariamente indisponível.',503);
    }
  },
  scheduled(event,env,ctx){ctx.waitUntil(purge(env,event.scheduledTime));},
};
