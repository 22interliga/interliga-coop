import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const target=process.argv[2];
if(!target) throw Error('Informe um novo arquivo privado de configuração fora do repositório.');
const tenant='piloto-local';
const users=['motorista','proprietario','fiscal','operacao','presidente','tv'].map(role=>({
  name:role,tenant,role,password:randomBytes(16).toString('hex'),
}));
const setup={users,vehicles:[{id:'PILOTO-01',tenant,owner:'proprietario'}]};
writeFileSync(target,JSON.stringify(setup,null,2),{flag:'wx',mode:0o600});
console.log('Configuração criada. Guarde o arquivo em pasta privada e não o compartilhe.');
