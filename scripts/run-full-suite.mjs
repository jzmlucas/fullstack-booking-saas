import { spawn } from 'node:child_process';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const groups = JSON.parse(await readFile(new URL('../tests/full-suite-groups.json', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const selected = has('--quick') ? ['base'] : ['base','billing','clubes','whatsapp',...(has('--no-build') ? [] : ['build'])];
if (has('--database')) selected.push('database');
if (has('--e2e')) selected.push('e2e');
const results=[];
if (selected.includes('database')) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL é obrigatório para --database; use npm run test:docker:db');
  const {spawnSync} = await import('node:child_process');
  const check = spawnSync(process.execPath,['scripts/test-db-safety.mjs'],{stdio:'inherit',env:process.env});
  if (check.status !== 0) process.exit(check.status || 1);
}
const reportDir=resolve('test-results/full-suite');
await mkdir(reportDir,{recursive:true});
const timeoutMs = Number(process.env.TEST_TIMEOUT_MS || 180000);
const scripts = JSON.parse(await readFile('package.json','utf8')).scripts;
for(const group of selected){
  for(const name of groups[group]){
    if(!scripts[name]){results.push({group,name,status:'MISSING',reason:'Script não encontrado'});continue;}
    if(group==='database' && !process.env.DATABASE_URL){results.push({group,name,status:'SKIP',reason:'DATABASE_URL não definido'});continue;}
    console.log(`\n=== [${group}] npm run ${name} ===`);
    const start=Date.now();
    const result=await new Promise(resolveResult=>{
      // npm sets npm_execpath for lifecycle scripts; invoking it through Node
      // avoids Windows' inability to spawn npm.cmd without a shell.
      const npmExecPath = process.env.npm_execpath;
      const command = npmExecPath
        ? process.execPath
        : process.platform === 'win32' ? 'npm.cmd' : 'npm';
      const commandArgs = npmExecPath
        ? [npmExecPath, 'run', name]
        : ['run', name];
      const child=spawn(command,commandArgs,{
        cwd:process.cwd(),
        env:process.env,
        stdio:['ignore','pipe','pipe'],
        shell:!npmExecPath && process.platform === 'win32',
      });
      let output='';
      const append=chunk=>{const s=String(chunk);process.stdout.write(s);output+=s.slice(0,100000);};
      child.stdout.on('data',append);child.stderr.on('data',append);
      const timer=setTimeout(()=>child.kill('SIGTERM'),timeoutMs);
      child.on('error',err=>{clearTimeout(timer);resolveResult({code:1,output:output+'\n'+err.message});});
      child.on('close',(code,signal)=>{clearTimeout(timer);resolveResult({code:code??1,signal,output});});
    });
    await writeFile(resolve(reportDir,name.replaceAll(':','-')+'.log'),result.output);
    results.push({group,name,status:result.code!==0?'FAIL':/(?:^|\n)SKIP:/m.test(result.output)?'SKIP':'PASS',durationMs:Date.now()-start,exitCode:result.code,signal:result.signal||null});
  }
}
const summary={createdAt:new Date().toISOString(),groups:selected,results,passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL'||x.status==='MISSING').length,skipped:results.filter(x=>x.status==='SKIP').length};
await writeFile(resolve(reportDir,'summary.json'),JSON.stringify(summary,null,2)+'\n');
await writeFile(resolve(reportDir,'summary.md'),`# Resultado dos testes\n\nData: ${summary.createdAt}\n\nPassaram: ${summary.passed} | Falharam: ${summary.failed} | Ignorados: ${summary.skipped}\n\n`+results.map(x=>`- ${x.status}: ${x.name}${x.reason?' — '+x.reason:''}`).join('\n')+'\n');
console.log('\nResumo em test-results/full-suite/summary.md');
process.exitCode=summary.failed?1:0;
