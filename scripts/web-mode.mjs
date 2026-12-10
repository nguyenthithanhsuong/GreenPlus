import { assertApplicationBackend } from '../packages/supabase-shared/src/backend-provider.mjs';
import { rootEnv } from './local-core.mjs';
import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
export function webOnlyEnv(env){assertApplicationBackend(env);return {...env,GREENPLUS_BACKEND:'supabase-online',GREENPLUS_DOCKER:'false',GREENPLUS_TENANCY_DEMO:'false',GREENPLUS_DOCKER_REMOTE_ENABLED:'false',GREENPLUS_DOCKER_INTERNAL_ENABLED:'false',GREENPLUS_TENANT_DATA_READ_PRODUCTS:'false',GREENPLUS_TENANT_DATA_READ_CATEGORIES:'false',GREENPLUS_AI_RUNTIME:'serverless'};}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
const portal=process.argv[2]??'all';
if(!['all','admin','client','shipper'].includes(portal)){console.error('Invalid web portal');process.exitCode=2;}else{
 const root=resolve(import.meta.dirname,'..');
 const args=['run','dev','--ui=tui','--env-mode=loose',...(portal==='all'?[]:[`--filter=web-${portal}`])];
 // Turbo JS shim invokes the correct platform binary; no command shell or user-supplied command.
 const child=spawn(process.execPath,[resolve(root,'node_modules/turbo/bin/turbo'),...args],{cwd:root,stdio:'inherit',env:webOnlyEnv(rootEnv())});
 child.on('error',()=>{process.exitCode=1;});child.on('exit',(code)=>{process.exitCode=code??1;});
}

}
