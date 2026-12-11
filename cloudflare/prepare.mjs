import { copyFileSync, mkdirSync } from 'node:fs';

const root=new URL('../',import.meta.url), assets=new URL('./assets/',import.meta.url);
mkdirSync(assets,{recursive:true});
for(const name of ['styles.css','acesso.css','marca-interliga.webp','transporte-coop.webp'])
  copyFileSync(new URL(name,root),new URL(name,assets));
for(const name of ['painel-gps.html','painel-gps.js'])
  copyFileSync(new URL('infra-real/'+name,root),new URL(name,assets));
