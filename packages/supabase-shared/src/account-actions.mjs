import { staffRoleAllowed, STAFF_SURFACES } from './staff-surface.mjs';
import { randomBytes,randomUUID,createHash,createHmac,timingSafeEqual } from 'node:crypto';
import {tokenHash,cookieToken,registerSession,sessionIsActive,consumeLoginAttempt,normalizeLoginEmail} from './account-security.mjs';
import {newTotpSecret,matchingStep,seal,unseal,hashPassword,verifyPassword} from './identity-crypto.mjs';
import {CLIENT_PORTAL_ROLES} from './client-portal-policy.mjs';
const roles={admin:['admin','manager','employee'],client:CLIENT_PORTAL_ROLES,shipper:['shipper','admin']};
const cookies={admin:'gp_admin_auth',client:'gp_customer_auth',shipper:'gp_shipper_session'};
const ttl={admin:28800,client:604800,shipper:28800};
const publicFields='user_id,name,email,phone,address,image_url,status,roles(role_name,is_admin),google_subject,mfa_secret';
const random=()=>randomBytes(32).toString('base64url');
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const roleOf=u=>String((Array.isArray(u?.roles)?u.roles[0]:u?.roles)?.role_name||'').toLowerCase();
const googleAllowed=role=>['customer','manager','shipper'].includes(role);
function secret(){const s=process.env.AUTH_HANDOFF_SECRET||process.env.AUTH_SESSION_SECRET;if(!s||Buffer.byteLength(s)<32)fail('Authentication unavailable',503);return s;}
function origin(){const raw=process.env.GREENPLUS_ACCOUNT_ORIGIN;if(!raw)fail('Account origin is not configured',503);const u=new URL(raw);if(u.origin!==raw|| (u.protocol!=='https:' && !(u.protocol==='http:'&&(['localhost','127.0.0.1'].includes(u.hostname)||(['admin.localhost','manager.localhost','client.localhost','shipper.localhost'].includes(u.hostname)&&u.port==='8080')))))fail('Invalid account origin',503);return u.origin;}
function cookie(name,value,age){return `${name}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${origin().startsWith('https:')?'; Secure':''}`;}
function json(data,status=200,extra={}){return Response.json(data,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer',...extra}});}
function redirect(path,values=[]){const h=new Headers({'Location':origin()+path,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});for(const c of values)h.append('Set-Cookie',c);return new Response(null,{status:303,headers:h});}
function signed(obj){const p=Buffer.from(JSON.stringify(obj)).toString('base64url');return p+'.'+createHmac('sha256',secret()).update(p).digest('base64url');}
function readSigned(raw){try{const [p,s,...rest]=raw.split('.');const expected=createHmac('sha256',secret()).update(p).digest('base64url');if(rest.length||!s||s.length!==expected.length||!timingSafeEqual(Buffer.from(s),Buffer.from(expected)))return null;const obj=JSON.parse(Buffer.from(p,'base64url').toString());return obj.exp>Date.now()?obj:null;}catch{return null;}}
async function byId(db,id){const {data,error}=await db.from('users').select(publicFields).eq('user_id',id).maybeSingle();if(error){console.warn('[GreenPlus auth] AUTH_ACCOUNT_LOOKUP_UNAVAILABLE');fail('Account unavailable',503);}return data;}
async function byEmail(db,email){const {data,error}=await db.from('users').select(publicFields).eq('email',email).maybeSingle();if(error){console.warn('[GreenPlus auth] AUTH_ACCOUNT_LOOKUP_UNAVAILABLE');fail('Account unavailable',503);}return data;}
function allowed(u,portal,surface){const role=roleOf(u);const row=Array.isArray(u?.roles)?u.roles[0]:u?.roles;return u&&u.status==='active'&&roles[portal].includes(role)&&(portal!=='admin'||!surface||staffRoleAllowed(surface,role))&&(portal!=='shipper'||role!=='admin'||row?.is_admin===true);}
async function current(db,request,portal,surface){const token=cookieToken(request,portal==='admin'&&surface?STAFF_SURFACES[surface].cookie:cookies[portal]);if(!token)fail('Login required',401);const {data,error}=await db.from('gp_sessions').select('user_id,id').eq('token_hash',tokenHash(token)).eq('portal',portal).is('revoked_at',null).gt('expires_at',new Date().toISOString()).maybeSingle();if(error)fail('Session unavailable',503);if(!data)fail('Login required',401);const user=await byId(db,data.user_id);if(!allowed(user,portal,surface))fail('Account denied',403);return {user,token,id:data.id};}
export async function enforceTotp(db,userId,role,code){const user=await byId(db,userId);if(!user||user.status!=='active'||roleOf(user)!==role)fail('Account denied',403);if(role==='admin')return;if(!user.mfa_secret){if(process.env.GREENPLUS_REQUIRE_STAFF_MFA==='true'&&role==='manager')fail('Contact administrator to enroll MFA before enforcing staff policy',403);return;}const step=matchingStep(unseal(user.mfa_secret),code);if(step===null)fail('MFA code required or invalid',401);const {data,error}=await db.rpc('gp_use_totp',{p_user:userId,p_secret:user.mfa_secret,p_step:step});if(error)fail('MFA unavailable',503);if(data!==true)fail('MFA code already used',401);}
function issue(user,portal){const sessionId=randomUUID(),loginTime=new Date().toISOString(),role=roleOf(user);const claims={userId:user.user_id,email:user.email,sessionId,loginTime,...(portal==='client'?{exp:Math.floor(Date.now()/1000)+ttl[portal]}:{role})};const encoded=Buffer.from(JSON.stringify(claims)).toString('base64url');const token=(portal==='client'?'gpc1':'gpv1')+'.'+encoded+'.'+createHmac('sha256',secret()).update(encoded).digest('base64url');return {token,session:{session_id:sessionId,user_id:user.user_id,login_time:loginTime,access_token:token},role_name:role,user:{user_id:user.user_id,name:user.name,email:user.email,phone:user.phone,address:user.address,image_url:user.image_url,status:user.status,role_name:role}};}
async function challenge(db,u,purpose,portal){const token=random();const {error}=await db.from('gp_auth_challenges').insert({token_hash:tokenHash(token),user_id:u.user_id,purpose,portal,expected_email:u.email.toLowerCase(),expected_subject:purpose==='google'?u.google_subject:null,expires_at:new Date(Date.now()+(purpose==='reset'?900000:300000)).toISOString()});if(error)fail('Challenge unavailable',503);return token;}
async function body(request){const ct=request.headers.get('content-type')||'';if(!ct.includes('application/json'))fail('JSON required',415);let count=0;const chunks=[];if(!request.body)fail('JSON required');const reader=request.body.getReader();try{while(true){const {value,done}=await reader.read();if(done)break;count+=value.length;if(count>8192){await reader.cancel();fail('Payload too large',413);}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}try{return JSON.parse(Buffer.concat(chunks).toString());}catch{fail('Invalid JSON');}}
function googleConfig(){const id=process.env.GOOGLE_OAUTH_CLIENT_ID,secret=process.env.GOOGLE_OAUTH_CLIENT_SECRET;if(!id||!secret)fail('Google login is not configured',503);return {id,secret,redirect:origin()+'/api/account-security/google-callback'};}
async function passwordCheck(db,u,password){const {data,error}=await db.from('users').select('password').eq('user_id',u.user_id).maybeSingle();if(error)fail('Account unavailable',503);if(!await verifyPassword(password,data?.password))fail('Current password invalid (use password reset for Google-only account)',401);}
export async function accountAction(db,portal,request,action,{staffSurface=null}={}){try{
 const browserPortal=portal==='admin'&&staffSurface==='manager'?'manager':portal;
 if(!roles[portal])fail('Unknown portal',404);
 const url=new URL(request.url);
 if(request.method==='GET'&&action==='google-start'){
   const config=googleConfig();const mode=url.searchParams.get('mode')==='link'?'link':'login';const active=mode==='link'?await current(db,request,portal,staffSurface):null;
   if(active&&!googleAllowed(roleOf(active.user)))fail('Google login not available for this role',403);
   const state=random(),verifier=random(),payload=signed({state,verifier,mode,portal,surface:browserPortal,session:active?tokenHash(active.token):null,exp:Date.now()+600000});
   const target=new URL('https://accounts.google.com/o/oauth2/v2/auth');target.search=new URLSearchParams({client_id:config.id,redirect_uri:config.redirect,response_type:'code',scope:'openid email profile',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',prompt:'select_account'}).toString();
   return new Response(null,{status:303,headers:{Location:target.href,'Set-Cookie':cookie('gp_google_'+browserPortal,payload,600),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
 }
 if(request.method==='GET'&&action==='google-callback'){
   const config=googleConfig();const state=readSigned(cookieToken(request,'gp_google_'+browserPortal));const code=url.searchParams.get('code');
   if(!state||state.portal!==portal||state.surface!==browserPortal||state.state!==url.searchParams.get('state')||!code)fail('Invalid OAuth state',400);
   const exchange=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:config.id,client_secret:config.secret,redirect_uri:config.redirect,grant_type:'authorization_code',code_verifier:state.verifier}),signal:AbortSignal.timeout(10000)});
   if(!exchange.ok)fail('Google authentication failed',401);const tokens=await exchange.json();if(typeof tokens.access_token!=='string')fail('Google authentication failed',401);
   const profile=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+tokens.access_token},signal:AbortSignal.timeout(10000)});if(!profile.ok)fail('Google profile unavailable',401);const g=await profile.json();
   if(g.email_verified!==true||typeof g.sub!=='string'||!g.sub||typeof g.email!=='string'||!g.email.toLowerCase().endsWith('@gmail.com'))fail('Verified Gmail account required',403);
   const email=normalizeLoginEmail(g.email);let user;
   if(state.mode==='link'){
      const active=await current(db,request,portal,staffSurface);if(tokenHash(active.token)!==state.session||active.user.email.toLowerCase()!==email||!googleAllowed(roleOf(active.user)))fail('Google account does not match',403);
      if(active.user.google_subject===g.sub)return redirect('/login?google=linked',[cookie('gp_google_'+browserPortal,'',0)]);
      const {error,data}=await db.from('users').update({google_subject:g.sub}).eq('user_id',active.user.user_id).eq('email',active.user.email).is('google_subject',null).select('user_id').maybeSingle();if(error||!data)fail('Google linking failed',409);
      return redirect('/login?google=linked',[cookie('gp_google_'+browserPortal,'',0),cookie(portal==='admin'&&staffSurface?STAFF_SURFACES[staffSurface].cookie:cookies[portal],'',0)]);
   }
   const linked=await db.from('users').select(publicFields).eq('google_subject',g.sub).maybeSingle();if(linked.error)fail('Account unavailable',503);user=linked.data;
   if(!user){if(await byEmail(db,email))fail('Link this Gmail from the existing GreenPlus account first',409);if(portal!=='client')fail('Internal account must be provisioned and linked first',403);
      const role=await db.from('roles').select('role_id').eq('is_customer',true).maybeSingle();if(role.error||!role.data)fail('Customer role unavailable',503);
      const created=await db.from('users').insert({email,name:String(g.name||email.split('@')[0]).slice(0,100),password:await hashPassword(random()),role_id:role.data.role_id,status:'active',google_subject:g.sub}).select(publicFields).single();if(created.error)fail('Account creation unavailable',409);user=created.data;
   }
   if(!allowed(user,portal,staffSurface)||!googleAllowed(roleOf(user))||user.email.toLowerCase()!==email)fail('Google account denied',403);
   const token=await challenge(db,user,'google',portal);return redirect('/account-security?google=complete',[cookie('gp_google_'+browserPortal,'',0),cookie('gp_google_pending_'+browserPortal,token,300)]);
 }
 if(request.method==='GET'&&action==='sessions'){
   const a=await current(db,request,portal,staffSurface);const {data,error}=await db.from('gp_sessions').select('id,portal,created_at,expires_at,device_label').eq('user_id',a.user.user_id).is('revoked_at',null).gt('expires_at',new Date().toISOString()).order('created_at',{ascending:false}).limit(100);if(error)fail('Session unavailable',503);return json({sessions:data,current:a.id,mfa:roleOf(a.user)!=='admin'&&!!a.user.mfa_secret,mfaAvailable:roleOf(a.user)!=='admin',google:!!a.user.google_subject});
 }
 if(request.method!=='POST')fail('Not found',404);
 if(request.headers.get('origin')!==origin())fail('Invalid origin',403);
 const input=await body(request);if(!input||typeof input!=='object'||Array.isArray(input))fail('Invalid request');
 if(action==='google-complete'){
   const token=cookieToken(request,'gp_google_pending_'+browserPortal);if(!token)fail('Google login expired',401);
   const q=await db.from('gp_auth_challenges').select('user_id,expected_email,expected_subject').eq('token_hash',tokenHash(token)).eq('purpose','google').eq('portal',portal).gt('expires_at',new Date().toISOString()).maybeSingle();if(q.error||!q.data)fail('Google login expired',401);
   const u=await byId(db,q.data.user_id);if(!allowed(u,portal,staffSurface)||!googleAllowed(roleOf(u))||u.email.toLowerCase()!==q.data.expected_email||!u.google_subject||u.google_subject!==q.data.expected_subject)fail('Account denied',403);
   await consumeLoginAttempt(db,u.email);await enforceTotp(db,u.user_id,roleOf(u),input.otp);
   const used=await db.from('gp_auth_challenges').delete().eq('token_hash',tokenHash(token)).eq('purpose','google').gt('expires_at',new Date().toISOString()).select('user_id').maybeSingle();if(used.error||!used.data)fail('Google login expired',401);
   const session=issue(u,portal);await registerSession(db,session.token,u.user_id,portal,ttl[portal]);const response=json({session:session.session,user:session.user,role_name:session.role_name});response.headers.append('Set-Cookie',cookie(portal==='admin'?STAFF_SURFACES[staffSurface||'admin'].cookie:cookies[portal],session.token,ttl[portal]));response.headers.append('Set-Cookie',cookie('gp_google_pending_'+browserPortal,'',0));return response;
 }
 if(action==='reset-request'){
   const email=normalizeLoginEmail(input.email);await consumeLoginAttempt(db,email);if(!process.env.RESEND_API_KEY||!process.env.GREENPLUS_RESET_FROM)fail('Reset email not configured',503);const user=await byEmail(db,email);
   if(allowed(user,portal,staffSurface)){const token=await challenge(db,user,'reset',portal);const link=origin()+'/account-security#reset='+encodeURIComponent(token);const send=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.GREENPLUS_RESET_FROM,to:[email],subject:'GreenPlus password reset',text:'Reset password (15 minutes): '+link+'\nIgnore this message if you did not request a reset.'}),signal:AbortSignal.timeout(10000)});if(!send.ok){await db.from('gp_auth_challenges').delete().eq('token_hash',tokenHash(token));/* do not expose existence */}}
   return json({message:'If eligible, a reset email will be sent.'});
 }
 if(action==='reset-complete'){
   if(typeof input.token!=='string'||! /^[A-Za-z0-9_-]{43}$/.test(input.token)||typeof input.password!=='string'||input.password.length<12||input.password.length>128)fail('Invalid token or password (12–128 characters)');
   const {data,error}=await db.rpc('gp_reset_password',{p_hash:tokenHash(input.token),p_portal:portal,p_password:await hashPassword(input.password)});if(error||data!==true)fail('Invalid or expired reset token',400);return json({message:'Password reset. Sign in again.'});
 }
 const a=await current(db,request,portal,staffSurface);
 if(action==='revoke'){
   if(input.id!=='all' && (typeof input.id!=='string'||! /^[0-9a-f-]{36}$/i.test(input.id)))fail('Invalid session ID');let q=db.from('gp_sessions').update({revoked_at:new Date().toISOString()}).eq('user_id',a.user.user_id).is('revoked_at',null);if(input.id!=='all')q=q.eq('id',input.id);const {error}=await q;if(error)fail('Revocation unavailable',503);return json({message:'Session revoked'});
 }
 if(roleOf(a.user)==='admin'&&['mfa-start','mfa-confirm','mfa-disable'].includes(action))fail('MFA is not available for Admin accounts',403);
 if(action==='mfa-start'){
   if(a.user.mfa_secret)fail('MFA already enabled',409);await consumeLoginAttempt(db,a.user.email);await passwordCheck(db,a.user,input.password);
   const secret=newTotpSecret();return json({secret,uri:'otpauth://totp/GreenPlus:'+encodeURIComponent(a.user.email)+'?secret='+secret+'&issuer=GreenPlus',challenge:seal(JSON.stringify({userId:a.user.user_id,secret,exp:Date.now()+300000,session:tokenHash(a.token)}))});
 }
 if(action==='mfa-confirm'){
   if(a.user.mfa_secret)fail('MFA already enabled',409);await consumeLoginAttempt(db,a.user.email);if(typeof input.challenge!=='string'||input.challenge.length>2048)fail('Invalid enrollment');const c=JSON.parse(unseal(input.challenge));if(c.userId!==a.user.user_id||c.exp<Date.now()||c.session!==tokenHash(a.token))fail('Enrollment expired');const step=matchingStep(c.secret,input.otp);if(step===null)fail('Invalid MFA code',401);
   const {data,error}=await db.from('users').update({mfa_secret:seal(c.secret),mfa_last_step:step}).eq('user_id',a.user.user_id).is('mfa_secret',null).select('user_id').maybeSingle();if(error||!data)fail('MFA enrollment unavailable',409);return json({message:'MFA enabled. Sign in again.'});
 }
 if(action==='mfa-disable'){
   if(roleOf(a.user)==='manager'&&process.env.GREENPLUS_REQUIRE_STAFF_MFA==='true')fail('Staff MFA required',403);if(!a.user.mfa_secret)fail('MFA not enabled',409);await consumeLoginAttempt(db,a.user.email);await passwordCheck(db,a.user,input.password);await enforceTotp(db,a.user.user_id,roleOf(a.user),input.otp);const {error}=await db.from('users').update({mfa_secret:null,mfa_last_step:-1}).eq('user_id',a.user.user_id).eq('mfa_secret',a.user.mfa_secret);if(error)fail('MFA unavailable',503);return json({message:'MFA disabled. Sign in again.'});
 }
 fail('Not found',404);
 }catch(e){return json({error:typeof e?.status==='number'?e.message:'Account service unavailable'},typeof e?.status==='number'?e.status:503);}}
