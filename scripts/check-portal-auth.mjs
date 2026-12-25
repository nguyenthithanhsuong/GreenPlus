/** Explicit operator smoke test; credentials only from process env, not files/args/output. */
import {readRootEnv,PROJECT_ROOT} from './lib/root-env.mjs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const portals={
 admin:{cookie:'gp_admin_auth',session:'/api/auth/session',logout:'/api/auth/sign-out',method:'POST',roles:['admin'],page:'/dashboard',business:'/api/stores'},
 manager:{cookie:'gp_manager_auth',session:'/api/auth/session',logout:'/api/auth/sign-out',method:'POST',roles:['manager','employee'],page:'/dashboard',business:'/api/stores'},
 shipper:{cookie:'gp_shipper_session',session:'/api/auth/me',logout:'/api/auth/sign-out',method:'POST',roles:['shipper'],page:'/'},
 client:{cookie:'gp_customer_auth',session:'/api/auth/customer-session',logout:'/api/auth/sync',method:'DELETE',roles:['customer'],page:'/profile'}
};
export function safeOrigin(raw){const u=new URL(raw);if(u.username||u.password||u.pathname!=='/'||u.search||u.hash||u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname)))throw Error('Use exact HTTPS or loopback portal origin');return u.origin;}
export async function probePortal(portal,base,creds,fetcher=fetch){
 const p=portals[portal]; if(!p)throw Error('Invalid portal');
 base=safeOrigin(base);
 const call=(path,init={})=>fetcher(base+path,{...init,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(30000)});
 let cookie='';
 const result={portal,origin:base,signIn:null,session:null,roleMatches:false,page:null,business:null,logout:null,revoked:null,provider:null,reason:null};
 try{
  const r=await call('/api/auth/sign-in',{method:'POST',headers:{'content-type':'application/json',origin:base},body:JSON.stringify(creds)});
  result.signIn=r.status;result.provider=r.headers.get('x-greenplus-provider');
  if(!r.ok){const b=await r.json().catch(()=>null);const e=String(b?.error??'');result.reason=/mfa|otp/i.test(e)?'MFA required/invalid':r.status===401?'Credentials or portal role rejected':r.status===403?'Role/origin/account policy rejected':r.status===429?'Rate limited':r.status>=500?'Provider/auth infrastructure unavailable':'Login rejected';return result;}
  const raw=(r.headers.getSetCookie?.()??[r.headers.get('set-cookie')??'']).find(x=>x.startsWith(p.cookie+'='));
  if(!raw){result.reason='Expected portal cookie missing';return result;}
  cookie=raw.split(';',1)[0];
  const h={cookie,origin:base};
  const s=await call(p.session,{headers:h});result.session=s.status;
  const data=await s.json().catch(()=>null);
  const role=String(data?.role??data?.user?.role_name??'').toLowerCase();
  result.roleMatches=p.roles.includes(role);
  if(!s.ok||!result.roleMatches){result.reason='Session or role validation failed';return result;}
  if((result.provider&&s.headers.get('x-greenplus-provider')!==result.provider)||(r.headers.get('x-greenplus-routing-version')&&r.headers.get('x-greenplus-routing-version')!==s.headers.get('x-greenplus-routing-version'))){result.reason='Provider changed during sign-in';return result;}
  const page=await call(p.page,{headers:h});result.page=page.status;await page.body?.cancel().catch(()=>{});
  if(page.status!==200)result.reason='Protected page unavailable or redirected';
  if(p.business){const business=await call(p.business,{headers:h});result.business=business.status;await business.body?.cancel().catch(()=>{});if(!business.ok)result.reason ||= 'Protected business API rejected session/scope';}
  return result;
 }catch{result.reason='Network or invalid response';return result;}
 finally{
  if(cookie)try{
    const l=await call(p.logout,{method:p.method,headers:{cookie,origin:base}});result.logout=l.status;
    const s=await call(p.session,{headers:{cookie}});result.revoked=[401,403].includes(s.status);
    if(!l.ok||!result.revoked)result.reason ||= 'Logout/revocation not verified';
  }catch{result.reason ||= 'Logout/revocation unavailable';}
 }
}
async function main(){
 const args=process.argv.slice(2),only=args[0]?.match(/^--portal=(admin|manager|shipper|client)$/)?.[1];
 if(args.length>1||args.length&&!only)throw Error('Usage: node scripts/check-portal-auth.mjs [--portal=manager]');
 const env=readRootEnv(PROJECT_ROOT);
 const all=only?[only]:Object.keys(portals);let failed=false;
 for(const p of all){
  const prefix='GP_AUTH_TEST_'+p.toUpperCase();
  const email=process.env[prefix+'_EMAIL'],password=process.env[prefix+'_PASSWORD'],otp=process.env[prefix+'_OTP'];
  if(!email||!password){console.log('[BLOCKED] '+p+': set process env '+prefix+'_EMAIL and '+prefix+'_PASSWORD');failed=true;continue;}
  const base=process.env[prefix+'_URL']||env['NEXT_PUBLIC_WEB_'+p.toUpperCase()+'_URL'];
  const result=await probePortal(p,base,{email,password,...(otp?{otp}:{})});
  console.log(JSON.stringify(result));if(result.reason||result.signIn!==200||result.session!==200||result.page!==200||!result.revoked)failed=true;
 }
 if(failed)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error('[BLOCKED] Invalid portal configuration or unavailable endpoint.');process.exitCode=1;});
