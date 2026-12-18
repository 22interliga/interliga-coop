/* ============================================================
   CMD005-F — sincronização centralizada (D1) dos módulos operacionais
   e credencial exclusiva do painel TV.

   Modelo: cada aparelho mantém uma réplica local (sync-real.js) e
   conversa com o Worker por duas rotas:
     GET  /dados/mudancas?desde=SEQ  -> documentos alterados depois de SEQ
     POST /dados/lote {ops:[...]}    -> gravações com controle de versão
   Garantias:
   - isolamento: toda consulta filtra pelo tenant da sessão;
   - permissões: matriz por papel x coleção (leitura e escrita);
   - integridade: cada gravação informa a versão em que se baseou; versão
     divergente = conflito (409 do item), nunca sobrescrita silenciosa;
   - duplicidade: opId único por tenant; reenvio devolve o mesmo resultado;
   - histórico: sync_log guarda toda gravação aceita (quem, papel, quando).
   ============================================================ */

// Coleções sincronizadas. fila_AAAA-MM-DD é uma coleção por dia.
const FILA = /^fila_\d{4}-\d{2}-\d{2}$/;
export const COLECOES = [
  'veiculos','pessoas','rotas','cooperativa','autorizacoesMotorista',
  'modalidade_dia','liberacoes','substituicoes','turnosCondutor',
  'fiscalizacoes','penalidades','revisoes','contestacoes',
  'financeiro','cobrancas','auditlog','config',
];
export const colecaoValida = col => typeof col==='string' && (COLECOES.includes(col) || FILA.test(col));
const grupo = col => FILA.test(col) ? 'fila' : col;

// Quem pode GRAVAR em cada coleção. auditlog: só inclusão (ver abaixo).
const ESCRITA = {
  operacao:     ['veiculos','pessoas','rotas','cooperativa','fila','modalidade_dia','liberacoes','substituicoes',
                 'turnosCondutor','penalidades','revisoes','auditlog','config'],
  presidente:   ['financeiro','cobrancas','cooperativa','contestacoes','revisoes','auditlog','config'],
  fiscal:       ['fila','fiscalizacoes','penalidades','revisoes','auditlog'],
  proprietario: ['autorizacoesMotorista','turnosCondutor','contestacoes','auditlog'],
  motorista:    ['auditlog'],
  tv:           [],
};
// Quem pode LER. Ausente da lista = sem acesso.
const LEITURA_RESTRITA = {
  financeiro: ['presidente','operacao','proprietario'],
  cobrancas:  ['presidente','operacao','proprietario'],
  auditlog:   ['presidente','operacao'],
};
const LEITURA_TV = ['veiculos','pessoas','rotas','cooperativa','fila','modalidade_dia','liberacoes',
  'autorizacoesMotorista','turnosCondutor','config'];
export function podeLer(role,col){
  const g=grupo(col);
  if(role==='tv')return LEITURA_TV.includes(g);
  if(LEITURA_RESTRITA[g])return LEITURA_RESTRITA[g].includes(role);
  return Object.hasOwn(ESCRITA,role);
}
export function podeGravar(role,col){ return (ESCRITA[role]||[]).includes(grupo(col)); }

// Painel TV e motorista veem só o nome de cada pessoa (sem telefone/documento).
function projetar(role,col,data){
  if(col==='pessoas' && (role==='tv'||role==='motorista') && data)
    return {id:data.id,nome:data.nome,tipo:data.tipo,situacao:data.situacao};
  return data;
}

// CMD005-G — isolamento entre proprietários NO SERVIDOR. Antes o papel
// "proprietario" recebia os dados de toda a cooperativa e só a tela filtrava.
// Agora recebe apenas os veículos de que é dono (ou responsável designado), o
// que se refere a eles, as próprias cobranças e os dados comuns da operação.
const COMUNS = ['rotas','modalidade_dia','config'];
async function escopoProprietario(u,query){
  const rows=(await query(`SELECT id FROM sync_docs WHERE tenant=? AND col='veiculos' AND deleted=0
    AND (json_extract(data,'$.proprietarioId')=? OR json_extract(data,'$.responsavelId')=?)`,u.tenant,u.name,u.name).all()).results;
  return new Set(rows.map(r=>r.id));
}
function projetarProprietario(u,meus,col,id,data){
  if(!data)return null;
  if(COMUNS.includes(col))return data;
  if(col==='cooperativa'){const {caixa,...publico}=data;return publico;}
  if(col==='pessoas')return id===u.name?data:{id:data.id,nome:data.nome,tipo:data.tipo,situacao:data.situacao};
  if(col==='veiculos')return data.proprietarioId===u.name||data.responsavelId===u.name?data:null;
  if(col==='cobrancas'||col==='financeiro')return data.cooperadoId===u.name?data:null;
  if(col==='contestacoes')return data.solicitanteId===u.name?data:null;
  if(col==='substituicoes')return meus.has(data.saiuId)||meus.has(data.entrouId)?data:null;
  return meus.has(data.veiculoId)?data:null; // fila, turnos, autorizações, penalidades, revisões…
}
// Documento excluído ou transferido: avisa a exclusão só a quem já o via.
async function jaEraDoProprietario(u,meus,query,r){
  const rows=(await query(`SELECT data FROM sync_log WHERE tenant=? AND col=? AND id=? AND data IS NOT NULL
    ORDER BY seq DESC LIMIT 20`,u.tenant,r.col,r.id).all()).results;
  return rows.some(x=>projetarProprietario(u,meus,r.col,r.id,JSON.parse(x.data)));
}
async function visaoProprietario(u,query,rows){
  const meus=await escopoProprietario(u,query), docs=[];
  for(const r of rows){
    const data=r.deleted?null:projetarProprietario(u,meus,r.col,r.id,JSON.parse(r.data));
    if(!data && !(await jaEraDoProprietario(u,meus,query,r)))continue;
    docs.push({col:r.col,id:r.id,version:r.version,deleted:!data,seq:r.seq,updated:r.updated,data});
  }
  return docs;
}
async function proprietarioPodeGravar(op,u,query){
  if(op.col==='auditlog')return true;
  const meus=await escopoProprietario(u,query);
  const meu=d=>op.col==='contestacoes'?d.solicitanteId===u.name:meus.has(d.veiculoId);
  if(op.data && !meu(op.data))return false;
  const atual=await query('SELECT data,deleted FROM sync_docs WHERE tenant=? AND col=? AND id=?',u.tenant,op.col,op.id).first();
  if(atual?.data && !atual.deleted && !meu(JSON.parse(atual.data)))return false;
  if(op.col==='contestacoes' && op.data){
    const pena=await query("SELECT data FROM sync_docs WHERE tenant=? AND col='penalidades' AND id=? AND deleted=0",u.tenant,String(op.data.penalidadeId||'')).first();
    return Boolean(pena && meus.has(JSON.parse(pena.data).veiculoId));
  }
  return true;
}

const ID = /^[A-Za-z0-9_.:@-]{1,96}$/;
const OP = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_DOC = 64*1024, MAX_OPS = 100;

export async function dados({path,method,url,u,query,batch,now,input,json,error}){
  if(path==='/dados/mudancas' && method==='GET'){
    const desde=Math.max(0,Math.floor(Number(url.searchParams.get('desde'))||0));
    const limite=Math.min(500,Math.max(1,Math.floor(Number(url.searchParams.get('limite'))||500)));
    const so=url.searchParams.get('col');
    if(so!==null && !colecaoValida(so))return error('Coleção inválida.',400);
    if(so!==null && !podeLer(u.role,so))return error('Sem permissão para esta coleção.',403);
    const rows=(await (so!==null
      ? query(`SELECT col,id,data,version,deleted,seq,updated,updatedBy FROM sync_docs
        WHERE tenant=? AND col=? AND seq>? ORDER BY seq LIMIT ?`,u.tenant,so,desde,limite)
      : query(`SELECT col,id,data,version,deleted,seq,updated,updatedBy FROM sync_docs
        WHERE tenant=? AND seq>? ORDER BY seq LIMIT ?`,u.tenant,desde,limite)).all()).results;
    const legiveis=rows.filter(r=>podeLer(u.role,r.col));
    const docs=u.role==='proprietario' ? await visaoProprietario(u,query,legiveis) : legiveis.map(r=>({col:r.col,id:r.id,version:r.version,
      deleted:!!r.deleted,seq:r.seq,updated:r.updated,updatedBy:r.updatedBy,
      data:r.deleted?null:projetar(u.role,r.col,JSON.parse(r.data))}));
    const cursor=rows.length?rows[rows.length-1].seq:desde;
    return json({docs,cursor,mais:rows.length===limite,agora:now});
  }
  if(path==='/dados/historico' && method==='GET'){
    if(!['operacao','presidente'].includes(u.role))return error('Histórico disponível só para a gestão.',403);
    const col=url.searchParams.get('col'), id=url.searchParams.get('id');
    if(!colecaoValida(col)||!ID.test(id||''))return error('Documento inválido.',400);
    const rows=(await query(`SELECT seq,version,op,at,by,role FROM sync_log WHERE tenant=? AND col=? AND id=?
      ORDER BY seq DESC LIMIT 100`,u.tenant,col,id).all()).results;
    return json(rows);
  }
  if(path==='/dados/lote' && method==='POST'){
    if(u.device)return error('Credencial do painel TV é somente leitura.',403);
    const p=await input();
    if(!Array.isArray(p.ops)||!p.ops.length||p.ops.length>MAX_OPS)return error('Lote inválido.',400);
    const resultados=[];
    for(const op of p.ops)resultados.push(await gravar(op,{u,query,batch,now}));
    return json({resultados,agora:now});
  }
  return error('Ação indisponível neste acesso.',403);
}

async function gravar(op,{u,query,batch,now}){
  const base={opId:op?.opId,col:op?.col,id:op?.id};
  if(!op||!OP.test(op.opId||'')||!colecaoValida(op.col)||!ID.test(op.id||''))return {...base,status:'invalido'};
  if(!podeGravar(u.role,op.col))return {...base,status:'negado'};
  const excluir=op.data===null;
  if(!excluir && (typeof op.data!=='object'||Array.isArray(op.data)))return {...base,status:'invalido'};
  if(u.role==='proprietario' && !(await proprietarioPodeGravar(op,u,query)))return {...base,status:'negado'};
  const texto=excluir?null:JSON.stringify({...op.data,id:op.id});
  if(texto&&texto.length>MAX_DOC)return {...base,status:'invalido',motivo:'documento grande demais'};
  // auditlog: registro de auditoria nunca é alterado nem excluído.
  const atual=await query('SELECT version,deleted,opId FROM sync_docs WHERE tenant=? AND col=? AND id=?',u.tenant,op.col,op.id).first();
  const repetida=await query('SELECT version FROM sync_log WHERE tenant=? AND opId=?',u.tenant,op.opId).first();
  if(repetida)return {...base,status:'duplicado',version:repetida.version};
  if(op.col==='auditlog' && atual)return {...base,status:'negado',motivo:'auditoria é só inclusão'};
  const esperado=Number.isSafeInteger(op.base)?op.base:0;
  if((atual?.version||0)!==esperado)return {...base,status:'conflito',version:atual?.version||0};
  const versao=esperado+1;
  await batch([
    query(`INSERT INTO sync_docs(tenant,col,id,data,version,deleted,seq,updated,updatedBy,opId)
      VALUES(?,?,?,?,?,?,(SELECT coalesce(max(seq),0)+1 FROM sync_log),?,?,?)
      ON CONFLICT(tenant,col,id) DO UPDATE SET data=excluded.data,version=excluded.version,deleted=excluded.deleted,
        seq=excluded.seq,updated=excluded.updated,updatedBy=excluded.updatedBy,opId=excluded.opId
      WHERE sync_docs.version=?`,
      u.tenant,op.col,op.id,texto,versao,excluir?1:0,now,u.name,op.opId,esperado),
    query(`INSERT INTO sync_log(seq,tenant,col,id,version,op,data,at,by,role,opId)
      SELECT d.seq,d.tenant,d.col,d.id,d.version,?,d.data,?,?,?,d.opId FROM sync_docs d
      WHERE d.tenant=? AND d.col=? AND d.id=? AND d.opId=?`,
      excluir?'excluir':'gravar',now,u.name,u.role,u.tenant,op.col,op.id,op.opId),
  ]);
  const gravado=await query('SELECT version,seq,opId FROM sync_docs WHERE tenant=? AND col=? AND id=?',u.tenant,op.col,op.id).first();
  if(gravado?.opId!==op.opId)return {...base,status:'conflito',version:gravado?.version||0};
  return {...base,status:'ok',version:gravado.version,seq:gravado.seq};
}

/* ---------- Credencial de aparelho do painel TV ---------- */
export const TOKEN_TV = /^tvd_[a-f0-9]{64}$/;
const diaMs=86400000;
export async function dispositivosTv({path,method,u,query,now,input,json,error,hex,sha}){
  if(!['operacao','presidente'].includes(u.role)||u.device)return error('Gestão de painéis TV só para Operação ou Presidência.',403);
  if(path==='/tv/dispositivos' && method==='GET'){
    const rows=(await query(`SELECT id,name,created,createdBy,expiry,revoked,revokedBy,lastSeen FROM tv_devices
      WHERE tenant=? ORDER BY created DESC LIMIT 50`,u.tenant).all()).results;
    return json(rows.map(r=>({...r,ativo:!r.revoked&&r.expiry>now})));
  }
  if(path==='/tv/dispositivos' && method==='POST'){
    const p=await input();
    const nome=typeof p.name==='string'?p.name.trim().slice(0,60):'';
    const dias=Math.floor(Number(p.dias));
    if(!nome||!(dias>=1&&dias<=365))return error('Informe o nome do painel e a validade (1 a 365 dias).',400);
    const ativos=await query('SELECT count(*) AS n FROM tv_devices WHERE tenant=? AND revoked IS NULL AND expiry>?',u.tenant,now).first();
    if(ativos.n>=10)return error('Limite de 10 painéis TV ativos. Revogue um antes de criar outro.',409);
    const token='tvd_'+hex(crypto.getRandomValues(new Uint8Array(32)));
    const id=hex(crypto.getRandomValues(new Uint8Array(8)));
    const expiry=now+dias*diaMs;
    await query(`INSERT INTO tv_devices(id,tenant,name,digest,created,createdBy,expiry) VALUES(?,?,?,?,?,?,?)`,
      id,u.tenant,nome,await sha(token),now,u.name,expiry).run();
    // O token só é mostrado agora; no banco fica apenas o hash.
    return json({id,name:nome,expiry,token},201);
  }
  if(path==='/tv/dispositivos/revogar' && method==='POST'){
    const p=await input();
    const r=await query(`UPDATE tv_devices SET revoked=?,revokedBy=? WHERE id=? AND tenant=? AND revoked IS NULL`,
      now,u.name,String(p.id||''),u.tenant).run();
    return r.meta.changes?json({ok:true}):error('Painel não encontrado ou já revogado.',404);
  }
  return error('Ação indisponível neste acesso.',403);
}

// Autentica a credencial de aparelho: devolve um "usuário" somente leitura
// com papel tv, ou null. lastSeen é gravado no máximo a cada 5 min.
export async function autenticarDispositivo(token,{query,now,sha}){
  const d=await query(`SELECT id,tenant,name,lastSeen FROM tv_devices WHERE digest=? AND revoked IS NULL AND expiry>?`,
    await sha(token),now).first();
  if(!d)return null;
  if(!d.lastSeen||now-d.lastSeen>300000)
    await query('UPDATE tv_devices SET lastSeen=? WHERE id=?',now,d.id).run();
  return {name:'tv:'+d.id,tenant:d.tenant,role:'tv',device:d.id,deviceName:d.name};
}
