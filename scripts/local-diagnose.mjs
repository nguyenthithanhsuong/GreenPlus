// Read-only diagnostic: no container environment, passwords, logs or keys are printed.
import {spawnSync} from 'node:child_process';
import {assertLocalDocker,rootEnv,localRequested,cachePath,localContainerNames} from './local-core.mjs';
import {existsSync} from 'node:fs';
import {totalmem,freemem} from 'node:os';
function run(args){const r=spawnSync('docker',args,{encoding:'utf8',timeout:30000,windowsHide:true});if(r.error||r.status!==0)throw Error('Docker '+args[0]+' failed ('+(r.error?.code??r.status)+')');return r.stdout.trim();}
try{
 const env=rootEnv(); console.log('Local requested:',localRequested(env),'Lab enabled:',env.GREENPLUS_DOCKER_LAB==='true');
 console.log('Host RAM GiB:',(totalmem()/2**30).toFixed(1),'Free:',(freemem()/2**30).toFixed(1));
 console.log('Local cache present:',existsSync(cachePath()));assertLocalDocker();
 console.log('Docker:',run(['info','--format','{{.ServerVersion}} | CPUs={{.NCPU}} | memory bytes={{.MemTotal}}']));
 const names=run(['ps','-a','--format','{{.Names}}']).split(/\r?\n/);const relevant=[...new Set([...localContainerNames(names),...names.filter(n=>/^greenplus-(?:three-tier-|services-|ai-assist-)/.test(n)||/^gp-(?:db|rest)-(?:pro|enterprise)-[a-f0-9]{32}$/.test(n))])];
 if(relevant.length){console.log(run(['inspect','--format','{{.Name}} status={{.State.Status}} oom={{.State.OOMKilled}} exit={{.State.ExitCode}} restarts={{.RestartCount}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}n/a{{end}}',...relevant]));const running=run(['ps','--format','{{.Names}}']).split(/\r?\n/).filter(n=>relevant.includes(n));if(running.length)console.log(run(['stats','--no-stream','--format','{{.Name}} CPU={{.CPUPerc}} RAM={{.MemUsage}}',...running]));}
 console.log(run(['system','df']));
 console.log('Next: npm run docker:local:check (starts prepared Local services; private Storage roundtrip).');
}catch(e){console.error('BLOCKED:',e.message);process.exitCode=1;}
