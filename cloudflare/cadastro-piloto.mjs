// CMD005-F — cadastro base da cooperativa real do piloto (tenant
// "piloto-coop") na sincronização centralizada. Gera um SQL idempotente:
// só INCLUI documentos que ainda não existem (nunca sobrescreve o que a
// cooperativa já alterou) e registra cada inclusão no histórico.
// Sem dado pessoal: as pessoas são as contas institucionais do piloto.
// Uso: node cloudflare/cadastro-piloto.mjs <saida.sql>
//      npx wrangler@4 d1 execute interliga-coop-piloto-gps --remote --file <saida.sql> --config cloudflare/wrangler.toml
import vm from 'node:vm';
import { readFileSync, writeFileSync } from 'node:fs';

const [saida] = process.argv.slice(2);
if(!saida) throw Error('Informe o arquivo SQL de saída.');
const TENANT = 'piloto-coop';
const raiz = new URL('../', import.meta.url);

// Reaproveita a rota oficial (geografia real Candeias ↔ Madre de Deus) da
// semeadura existente, sem copiar nenhum dado fictício de pessoas.
const store = {};
const localStorage = { getItem:k => store[k] ?? null, setItem:(k,v) => { store[k] = String(v); }, removeItem:k => { delete store[k]; } };
const ctx = { console, localStorage, document:{ addEventListener(){} } };
ctx.window = ctx; vm.createContext(ctx);
for(const f of ['config.js','db.js']) vm.runInContext(readFileSync(new URL(f, raiz),'utf8'), ctx, { filename:f });
await ctx.seedIfEmpty();
const C = ctx.COOP;
const rota = (await ctx.DB.all('rotas')).find(r => r.id === C.ROTA_PADRAO);
if(!rota) throw Error('Rota padrão não encontrada na semeadura.');

const todosDias = [0,1,2,3,4,5,6];
const pessoas = [
  { id:'motorista',    tipo:'Motorista',    nome:'Motorista piloto 1' },
  { id:'motorista02',  tipo:'Motorista',    nome:'Motorista piloto 2' },
  { id:'motorista03',  tipo:'Motorista',    nome:'Motorista piloto 3' },
  { id:'proprietario', tipo:'Proprietário', nome:'Proprietário piloto' },
  { id:'fiscal',       tipo:'Fiscal',       nome:'Fiscal piloto' },
  { id:'operacao',     tipo:'Supervisor',   nome:'Operação piloto' },
  { id:'presidente',   tipo:'Presidente',   nome:'Presidência piloto' },
].map(p => ({ ...p, telefone:'', doc:'', situacao:'Ativo' }));
const motoristas = ['motorista','motorista02','motorista03'];
const veiculos = [1,2,3].map(i => ({
  id:'PILOTO-0'+i, prefixo:'PILOTO-0'+i, placa:'', modelo:'', marca:'', ano:'', capacidade:'',
  proprietarioId:'proprietario', motoristaId:motoristas[i-1], cobradorId:'', responsavelId:'',
  situacao:'Ativo', escalaDias:todosDias, documentacao:'OK', ordemBase:i,
}));
const docs = [
  ['cooperativa','coop',{ id:'coop', nome:C.COOPERATIVA, rota:C.ROTA, cnpj:'', presidente:'', caixa:0 }],
  ['rotas', rota.id, rota],
  ...pessoas.map(p => ['pessoas', p.id, p]),
  ...veiculos.map(v => ['veiculos', v.id, v]),
  ...veiculos.map(v => ['autorizacoesMotorista', `aut_${v.id}_${v.motoristaId}`,
    { id:`aut_${v.id}_${v.motoristaId}`, veiculoId:v.id, motoristaId:v.motoristaId, autorizadoPorId:'proprietario', status:'ativo', criadoEm:0 }]),
  ['config','geral',{ id:'geral', INTERVALO_MIN:C.INTERVALO_MIN, PRIMEIRA_SAIDA:C.PRIMEIRA_SAIDA, TOLERANCIA_MIN:C.TOLERANCIA_MIN,
    INTERVALO_PARADA_MIN:C.INTERVALO_PARADA_MIN, TEMPO_AB_MIN:C.TEMPO_AB_MIN }],
];

const q = s => "'" + String(s).replaceAll("'","''") + "'";
const agora = Date.now();
const sql = [];
for(const [col,id,data] of docs){
  const op = 'cadastro-inicial-' + col + '-' + id.replace(/[^A-Za-z0-9_-]/g,'_');
  const json = JSON.stringify({ ...data, id });
  sql.push(`INSERT INTO sync_docs(tenant,col,id,data,version,deleted,seq,updated,updatedBy,opId)
SELECT ${q(TENANT)},${q(col)},${q(id)},${q(json)},1,0,(SELECT coalesce(max(seq),0)+1 FROM sync_log),${agora},'cadastro-inicial',${q(op)}
WHERE EXISTS(SELECT 1 FROM tenants WHERE id=${q(TENANT)})
AND NOT EXISTS(SELECT 1 FROM sync_docs WHERE tenant=${q(TENANT)} AND col=${q(col)} AND id=${q(id)});`);
  sql.push(`INSERT INTO sync_log(seq,tenant,col,id,version,op,data,at,by,role,opId)
SELECT d.seq,d.tenant,d.col,d.id,d.version,'gravar',d.data,${agora},'cadastro-inicial','operacao',d.opId FROM sync_docs d
WHERE d.tenant=${q(TENANT)} AND d.col=${q(col)} AND d.id=${q(id)} AND d.opId=${q(op)}
AND NOT EXISTS(SELECT 1 FROM sync_log WHERE tenant=${q(TENANT)} AND opId=${q(op)});`);
}
writeFileSync(saida, sql.join('\n') + '\n');
console.log(`${docs.length} documentos base para ${TENANT} em ${saida}`);
