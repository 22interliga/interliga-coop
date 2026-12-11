import { createServer } from 'node:http';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const roles = ['motorista','proprietario','fiscal','operacao','presidente','tv'];
const digest = value => createHash('sha256').update(value).digest('hex');
const duration = 8 * 60 * 60 * 1000;
const retain = 24 * 60 * 60 * 1000;

export function createPilot({ file=':memory:', now=Date.now }={}) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, tenant TEXT NOT NULL, role TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS vehicles (tenant TEXT, id TEXT, owner TEXT NOT NULL, PRIMARY KEY(tenant,id));
    CREATE TABLE IF NOT EXISTS shifts (id TEXT PRIMARY KEY, tenant TEXT, vehicle TEXT, driver TEXT, start INTEGER, end INTEGER);
    CREATE TABLE IF NOT EXISTS samples (tenant TEXT, shift TEXT, id TEXT, captured INTEGER, received INTEGER, lat REAL, lon REAL, accuracy REAL, speed REAL, PRIMARY KEY(tenant,shift,id));
  `);
  const clients = new Set(), sessions = new Map(), attempts = new Map();

  function addUser({name,tenant,role,password}){
    if(!/^[a-z0-9_-]{2,40}$/i.test(name)||!/^[a-z0-9_-]{2,40}$/i.test(tenant)||!roles.includes(role)||typeof password!=='string'||password.length<12)
      throw Error('Conta inválida. Use senha exclusiva com pelo menos 12 caracteres.');
    const salt=randomBytes(16).toString('hex');
    db.prepare('INSERT OR IGNORE INTO users VALUES (?,?,?,?,?)').run(name,tenant,role,salt,scryptSync(password,salt,64).toString('hex'));
  }
  function addVehicle(tenant,id,owner){
    if(!db.prepare("SELECT 1 FROM users WHERE name=? AND tenant=? AND role='proprietario'").get(owner,tenant)) throw Error('Proprietário inválido.');
    db.prepare('INSERT OR IGNORE INTO vehicles VALUES (?,?,?)').run(tenant,id,owner);
  }
  function addShift(tenant,vehicle,driver,start,end,owner){
    if(!db.prepare('SELECT 1 FROM vehicles WHERE tenant=? AND id=? AND owner=?').get(tenant,vehicle,owner) ||
       !db.prepare("SELECT 1 FROM users WHERE tenant=? AND name=? AND role='motorista'").get(tenant,driver) ||
       !Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<=start||end-start>duration)
      throw Error('Turno ou vínculo inválido.');
    if(db.prepare('SELECT 1 FROM shifts WHERE tenant=? AND (vehicle=? OR driver=?) AND start<? AND end>?').get(tenant,vehicle,driver,end,start))
      throw Error('Veículo ou motorista já tem turno nesse intervalo.');
    const id=randomUUID();
    db.prepare('INSERT INTO shifts VALUES (?,?,?,?,?,?)').run(id,tenant,vehicle,driver,start,end);
    return {id,vehicle,start,end};
  }
  function active(user){
    return db.prepare('SELECT id,vehicle,start,end FROM shifts WHERE tenant=? AND driver=? AND start<=? AND end>?')
      .get(user.tenant,user.name,now(),now())||null;
  }
  function positions(user){
    const query=`SELECT s.vehicle, v.owner, s.driver, s.end, p.captured, p.received, p.lat, p.lon, p.accuracy, p.speed
      FROM samples p JOIN shifts s ON s.id=p.shift AND s.tenant=p.tenant
      JOIN vehicles v ON v.tenant=s.tenant AND v.id=s.vehicle
      WHERE p.tenant=? AND p.received>=? AND p.rowid=(SELECT q.rowid FROM samples q
        JOIN shifts t ON t.id=q.shift AND t.tenant=q.tenant WHERE q.tenant=p.tenant AND t.vehicle=s.vehicle
        ORDER BY q.captured DESC,q.received DESC,q.rowid DESC LIMIT 1)`;
    return db.prepare(query).all(user.tenant,now()-retain)
      .filter(p=>user.role==='proprietario'?p.owner===user.name:user.role==='motorista'?p.driver===user.name:true)
      .map(({owner,driver,end,...p})=>({...p,source:'gps-real',fresh:now()-p.captured<=60000&&now()<end}));
  }
  function broadcast(){
    for(const client of clients){
      if(client.user.exp<=now() || !sessions.has(client.token)) {client.res.end();continue;}
      if(!client.res.writableNeedDrain) client.res.write('data: '+JSON.stringify(positions(client.user))+'\n\n');
    }
  }
  const timer=setInterval(()=>{
    db.prepare('DELETE FROM samples WHERE received<?').run(now()-retain);
    for(const [id,s] of sessions) if(s.exp<=now()) sessions.delete(id);
    for(const [ip,a] of attempts) if(a.until<=now()) attempts.delete(ip);
    broadcast();
  },15000).unref();

  async function body(req){
    let n=0;const chunks=[];
    for await(const b of req){n+=b.length;if(n>8192) throw Error('Corpo excede limite.');chunks.push(b);}
    return JSON.parse(Buffer.concat(chunks).toString());
  }
  function send(res,status,value){
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(JSON.stringify(value));
  }
  const server=createServer(async(req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname;
    const fail=(status,error)=>send(res,status,{error});
    try{
      if(path==='/' && req.method==='GET'){
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'});
        return res.end(readFileSync(new URL('./monitor.html',import.meta.url)));
      }
      if(path==='/login' && req.method==='POST'){
        const ip=req.socket.remoteAddress;
        const a=attempts.get(ip)||{count:0,until:now()+60000};
        if(a.until<=now()){a.count=0;a.until=now()+60000;}
        if(a.count>=10) return fail(429,'Aguarde antes de tentar novamente.');
        a.count++;attempts.set(ip,a);
        const input=await body(req);
        const user=db.prepare('SELECT * FROM users WHERE name=?').get(String(input.name||''));
        const check=scryptSync(String(input.password||''),user?.salt||'invalid',64);
        if(!user||!timingSafeEqual(check,Buffer.from(user.hash,'hex'))) return fail(401,'Credenciais inválidas.');
        attempts.delete(ip);
        const token=randomBytes(32).toString('hex'), exp=now()+duration;
        sessions.set(digest(token),{tenant:user.tenant,role:user.role,name:user.name,exp});
        return send(res,200,{token,role:user.role,exp});
      }
      const token=digest(String(req.headers.authorization||'').replace(/^Bearer /,''));
      const user=sessions.get(token);
      if(!user || user.exp<=now()) return fail(401,'Sessão inválida ou vencida.');
      if(path==='/logout'&&req.method==='POST'){sessions.delete(token);broadcast();return send(res,200,{ok:true});}
      if(path==='/turno'&&req.method==='GET'&&user.role==='motorista') return send(res,200,active(user));
      if(path==='/turnos'&&req.method==='POST'&&user.role==='proprietario'){
        const p=await body(req);
        return send(res,201,addShift(user.tenant,p.vehicle,p.driver,p.start,p.end,user.name));
      }
      if(path==='/gps'&&req.method==='POST'&&user.role==='motorista'){
        const p=await body(req);
        const shift=db.prepare('SELECT * FROM shifts WHERE id=? AND tenant=? AND driver=?').get(String(p.shift||''),user.tenant,user.name);
        const received=now();
        if(!shift||!Number.isSafeInteger(p.captured)||p.captured<shift.start||p.captured>=shift.end||p.captured>received+5000||received-p.captured>retain)
          return fail(403,'Amostra fora do turno autorizado.');
        if(!/^[0-9a-f-]{36}$/i.test(p.id||'')||!Number.isFinite(p.lat)||Math.abs(p.lat)>90||
           !Number.isFinite(p.lon)||Math.abs(p.lon)>180||!Number.isFinite(p.accuracy)||p.accuracy<0||p.accuracy>10000||
           !(p.speed==null||(Number.isFinite(p.speed)&&p.speed>=0&&p.speed<=100))) return fail(400,'Amostra inválida.');
        const result=db.prepare('INSERT OR IGNORE INTO samples VALUES (?,?,?,?,?,?,?,?,?)')
          .run(user.tenant,shift.id,p.id,p.captured,received,p.lat,p.lon,p.accuracy,p.speed??null);
        if(result.changes) broadcast();
        return send(res,200,{ok:true,duplicate:!result.changes});
      }
      if(path==='/posicoes'&&req.method==='GET') return send(res,200,positions(user));
      if(path==='/stream'&&req.method==='GET'){
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'});
        const client={res,user,token};
        clients.add(client);res.on('close',()=>clients.delete(client));broadcast();
        return;
      }
      return fail(403,'Ação indisponível para este perfil.');
    }catch(error){ if(!res.headersSent) fail(400,error.message);else res.end(); }
  });
  server.on('close',()=>{clearInterval(timer);db.close();});
  return {server,addUser,addVehicle,addShift};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const pilot=createPilot({file:process.env.COOP_DB||'coop-piloto.sqlite'});
  if(process.argv[2]){
    const setup=JSON.parse(readFileSync(process.argv[2],'utf8'));
    for(const u of setup.users) pilot.addUser(u);
    for(const v of setup.vehicles) pilot.addVehicle(v.tenant,v.id,v.owner);
    for(const s of setup.shifts||[]) pilot.addShift(s.tenant,s.vehicle,s.driver,s.start,s.end,s.owner);
  }
  const port=Number(process.env.COOP_PORT||8741);
  pilot.server.listen(port,'127.0.0.1',()=>console.log(`Piloto local em http://127.0.0.1:${port}`));
}
