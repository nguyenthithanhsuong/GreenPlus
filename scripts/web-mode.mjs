import { assertSupabaseOnlineBackend } from '../packages/supabase-shared/src/backend-provider.mjs';
import { rootEnv } from './local-core.mjs';
import {resolve} from 'node:path';
import {runWorkspace} from './dev-workspace.mjs';
export function webOnlyEnv(env){assertSupabaseOnlineBackend(env);return {...env,GREENPLUS_BACKEND:'supabase-online',GREENPLUS_DOCKER:'false',GREENPLUS_TENANCY_DEMO:'false',GREENPLUS_DOCKER_REMOTE_ENABLED:'false',GREENPLUS_DOCKER_INTERNAL_ENABLED:'false',GREENPLUS_TENANT_DATA_READ_PRODUCTS:'false',GREENPLUS_TENANT_DATA_READ_CATEGORIES:'false',GREENPLUS_AI_RUNTIME:'serverless'};}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
const portal=process.argv[2]??'all';
if(!['all','admin','manager','client','shipper'].includes(portal)){console.error('Invalid web portal');process.exitCode=2;}else{
 const root=resolve(import.meta.dirname,'..');
 const webEnv=webOnlyEnv(rootEnv());
 // Keep each portal in an independent process. Full, prefixed output is streamed
 // for every portal, and an individual failure leaves the others running.
 runWorkspace({root,withAI:false,withLab:false,portal:portal==='all'?null:portal,webEnv,streamLogs:true})
  .catch(error=>{console.error(`[GreenPlus web] ${error.message}`);process.exitCode=1;});
}

}
