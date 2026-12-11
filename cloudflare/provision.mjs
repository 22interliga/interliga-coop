import { randomBytes,createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const [credentials,sql]=process.argv.slice(2);
if(!credentials||!sql)throw Error('Informe caminhos privados para as credenciais e o SQL de provisionamento.');
const tenant='piloto-coop';
const roles=['motorista','proprietario','fiscal','operacao','presidente','tv'];
const accounts=roles.map(role=>({name:role,role,password:randomBytes(24).toString('hex')}));
for(const suffix of ['02','03'])accounts.push({name:'motorista'+suffix,role:'motorista',password:randomBytes(24).toString('hex')});
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const statements=[`INSERT INTO tenants VALUES(${quote(tenant)});`];
for(const u of accounts){
  const digest=createHash('sha256').update(u.name+'\0'+u.password).digest('hex');
  statements.push(`INSERT INTO users VALUES(${[u.name,tenant,u.role,digest].map(quote).join(',')});`);
}
for(let slot=1;slot<=3;slot++)
  statements.push(`INSERT INTO vehicles(tenant,id,owner,slot) VALUES(${[tenant,'PILOTO-0'+slot,'proprietario'].map(quote).join(',')},${slot});`);
writeFileSync(credentials,JSON.stringify({tenant,accounts},null,2),{mode:0o600,flag:'wx'});
writeFileSync(sql,statements.join('\n')+'\n',{mode:0o600,flag:'wx'});
console.log('Arquivos privados gerados. Aplique o SQL apenas ao D1 exclusivo do piloto.');
