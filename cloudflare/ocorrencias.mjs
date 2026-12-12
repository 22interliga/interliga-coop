export const tipos={
  quebra:'Carro quebrou',congestionamento:'Congestionamento',acidente:'Acidente na via',outra:'Outra ocorrência',
};
const uuid=x=>typeof x==='string'&&/^[0-9a-f-]{36}$/i.test(x);
const texto=x=>typeof x==='string'?x.trim().slice(0,240):'';
const horas=24*3600000;

export async function ocorrencias({path,method,url,u,query,now,input,json,error}){
  const motorista=u.role==='motorista';
  const turno=()=>query(`SELECT s.* FROM shifts s WHERE s.tenant=? AND s.driver=? AND s.start<=?
      AND min(s.end,coalesce(s.ended,s.end))>? LIMIT 1`,u.tenant,u.name,now,now).first();
  if(method==='GET' && path==='/ocorrencias'){
    const active=motorista?await turno():null;
    const gps=active?await query('SELECT lat,lon,captured FROM samples WHERE tenant=? AND vehicle=? ORDER BY captured DESC LIMIT 1',u.tenant,active.vehicle).first():null;
    const local=gps&&now-gps.captured<=90000&&active.direction;
    const requestedFrom=Number(url.searchParams.get('de'))||now-7*horas;
    const from=Math.max(now-30*horas,Math.min(now,requestedFrom));
    const to=Math.min(now+1,Number(url.searchParams.get('ate'))||now+1);
    const prefix=texto(url.searchParams.get('veiculo'));
    const direction=texto(url.searchParams.get('sentido'));
    const rows=(await query(`SELECT o.id,o.vehicle,o.driver,o.shift,o.tripStart,o.direction,o.kind,o.captured,
      o.lat,o.lon,o.accuracy,o.note,o.review,o.resolved,o.resolvedBy,o.resolution,
      (SELECT count(*) FROM occurrence_confirmations c WHERE c.occurrence=o.id) AS confirmations,
      EXISTS(SELECT 1 FROM occurrence_confirmations c WHERE c.occurrence=o.id AND c.vehicle=?) AS confirmed
      FROM occurrences o JOIN vehicles v ON v.tenant=o.tenant AND v.id=o.vehicle WHERE o.tenant=? AND o.captured>=? AND o.captured<?
      AND (?='' OR o.vehicle=?) AND (?='' OR o.direction=?)
      AND (?!='proprietario' OR v.owner=?)
      AND (?!='motorista' OR o.driver=? OR (
        ?=1 AND o.kind='congestionamento' AND o.resolved IS NULL AND o.captured>=? AND o.direction=?
        AND abs(o.lat-?)<=0.009 AND abs(o.lon-?)<=0.009))
      ORDER BY o.captured DESC LIMIT 100`,
      active?.vehicle||'',u.tenant,from,to,prefix,prefix,direction,direction,u.role,u.name,u.role,u.name,
      Number(!!local),now-30*60000,active?.direction||'',gps?.lat??0,gps?.lon??0).all()).results;
    return json(rows.map(row=>motorista&&row.driver!==u.name?{
      id:row.id,kind:row.kind,direction:row.direction,captured:row.captured,
      confirmations:row.confirmations,confirmed:row.confirmed,compartilhada:true,
    }:row));
  }
  if(method!=='POST')return error('Ação indisponível.',403);
  const p=await input(), id=p.id;
  if(!uuid(id))return error('Identificador inválido.',400);
  if(path==='/ocorrencias'&&motorista){
    if(!Object.hasOwn(tipos,p.kind)||!Number.isSafeInteger(p.captured)||p.captured>now+5000||now-p.captured>horas)
      return error('Dados da ocorrência inválidos.',400);
    const previous=await query('SELECT 1 FROM occurrences WHERE id=? AND tenant=? AND driver=?',id,u.tenant,u.name).first();
    if(previous)return json({ok:true,duplicate:true});
    const s=await query('SELECT * FROM shifts WHERE id=? AND tenant=? AND driver=?',String(p.shift||''),u.tenant,u.name).first();
    if(!s||p.captured<s.start||p.captured>=Math.min(s.end,s.ended??s.end))return error('Turno não autorizado para o registro.',403);
    const gps=[p.lat,p.lon,p.accuracy].every(Number.isFinite)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180&&p.accuracy>=0&&p.accuracy<=10000;
    const ponto=gps?p:await query(`SELECT lat,lon,accuracy FROM samples WHERE shift=? AND tenant=? AND captured BETWEEN ? AND ?
      ORDER BY captured DESC LIMIT 1`,s.id,u.tenant,p.captured-90000,p.captured+5000).first();
    const inserted=await query(`INSERT OR IGNORE INTO occurrences
      (id,tenant,vehicle,driver,shift,tripStart,direction,kind,captured,received,lat,lon,accuracy,note)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM occurrences WHERE tenant=? AND driver=? AND captured>=?)<20`,
      id,u.tenant,s.vehicle,u.name,s.id,s.tripStart,s.direction,p.kind,p.captured,now,
      ponto?.lat??null,ponto?.lon??null,ponto?.accuracy??null,texto(p.note),u.tenant,u.name,now-horas).run();
    if(!inserted.meta.changes){
      const same=await query('SELECT 1 FROM occurrences WHERE id=? AND tenant=? AND driver=?',id,u.tenant,u.name).first();
      return same?json({ok:true,duplicate:true}):error('Limite diário de ocorrências atingido.',429);
    }
    return json({ok:true,duplicate:false},201);
  }
  const row=await query(`SELECT o.*,v.owner FROM occurrences o JOIN vehicles v ON v.tenant=o.tenant AND v.id=o.vehicle
    WHERE o.id=? AND o.tenant=?`,id,u.tenant).first();
  if(!row)return error('Ocorrência indisponível.',403);
  if(path==='/ocorrencias/normalizar'&&(row.driver===u.name||['operacao','fiscal'].includes(u.role))){
    if(!uuid(p.key))return error('Identificador de resolução inválido.',400);
    if(row.resolveKey===p.key)return json({ok:true,duplicate:true});
    if(row.resolved)return error('Ocorrência já normalizada.',409);
    const captured=motorista?p.captured:now;
    if(!Number.isSafeInteger(captured)||captured<row.captured||captured>now+5000||now-captured>horas)
      return error('Horário de normalização inválido.',400);
    const reason=texto(p.note);
    const updated=await query(`UPDATE occurrences SET resolved=?,resolvedBy=?,resolution=?,resolveKey=?
      WHERE id=? AND tenant=? AND resolved IS NULL`,captured,u.name,reason||'Normalização informada',p.key,id,u.tenant).run();
    return updated.meta.changes?json({ok:true}):error('Ocorrência já normalizada.',409);
  }
  if(path==='/ocorrencias/confirmar'&&motorista){
    const s=await turno();
    const gps=s&&await query('SELECT lat,lon,captured FROM samples WHERE tenant=? AND vehicle=? ORDER BY captured DESC LIMIT 1',u.tenant,s.vehicle).first();
    if(!s||s.vehicle===row.vehicle||!s.direction||s.direction!==row.direction||row.kind!=='congestionamento'||row.resolved||
      now-row.captured>30*60000||!gps||now-gps.captured>90000||row.lat==null||
      Math.abs(row.lat-gps.lat)>0.009||Math.abs(row.lon-gps.lon)>0.009)
      return error('Confirmação disponível apenas a outro veículo no mesmo trecho.',403);
    const res=await query('INSERT OR IGNORE INTO occurrence_confirmations VALUES (?,?,?,?)',id,s.vehicle,u.name,now).run();
    return json({ok:true,duplicate:!res.meta.changes});
  }
  return error('Ação indisponível para este perfil.',403);
}
