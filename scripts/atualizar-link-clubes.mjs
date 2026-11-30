// Execute a partir da raiz do projeto: node scripts/atualizar-link-clubes.mjs
import fs from 'node:fs';
import path from 'node:path';
const root=process.cwd();
const dirs=['app/teste/clubes','src/app/teste/clubes'];
let count=0;
for(const dir of dirs){const full=path.join(root,dir);if(!fs.existsSync(full))continue;for(const name of fs.readdirSync(full)){if(!/\.(tsx|jsx|ts|js)$/.test(name))continue;const file=path.join(full,name);let s=fs.readFileSync(file,'utf8');if(!s.includes('Conhecer clubes para negócios'))continue;const updated=s.replace(/(href\s*=\s*["'`])(?:http:\/\/localhost:3000)?\/#clubes(["'`])/g,'$1/clubes-para-negocios$2');if(updated!==s){fs.writeFileSync(file,updated);count++;console.log('Atualizado:',file);}}}
if(!count)console.log('Nenhum link alterado automaticamente. Procure pelo texto "Conhecer clubes para negócios" e altere href para /clubes-para-negocios.');
