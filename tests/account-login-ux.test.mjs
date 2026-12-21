import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {needsOtp,loginFeedback} from '../packages/support-ui/auth-feedback.mjs';
import {accountAction,enforceTotp} from '../packages/supabase-shared/src/account-actions.mjs';
import {seal,totp,base32} from '../packages/supabase-shared/src/identity-crypto.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
function dbFor(user,result=true){return {from(){return {select(){return this},eq(){return this},async maybeSingle(){return {data:user}}}},async rpc(name){assert.equal(name,'gp_use_totp');return {data:result}}};}
test('only verified MFA challenge reveals OTP; not session 401, rate limit or 503',()=>{
 assert.equal(needsOtp(401,'MFA code required or invalid'),true);
 assert.equal(needsOtp(401,'MFA code already used'),true);
 for(const code of [400,403,429,503])assert.equal(needsOtp(code,'MFA code required or invalid'),false);
 assert.equal(needsOtp(401,'Invalid credentials'),false);
 assert.match(loginFeedback(503,'private error'),/chưa sẵn sàng/);
});
test('unenrolled MFA optional, enrolled MFA required, replay rejected and staff policy retained',async()=>{
 const policy=process.env.GREENPLUS_REQUIRE_STAFF_MFA,keyBefore=process.env.GREENPLUS_MFA_ENCRYPTION_KEY;
 try{
  process.env.GREENPLUS_REQUIRE_STAFF_MFA='false';process.env.GREENPLUS_MFA_ENCRYPTION_KEY='ab'.repeat(32);
  const u={user_id:'id',status:'active',roles:{role_name:'manager'},mfa_secret:null};
  await enforceTotp(dbFor(u),'id','manager','');
  process.env.GREENPLUS_REQUIRE_STAFF_MFA='true';await assert.rejects(enforceTotp(dbFor(u),'id','manager',''),e=>e.status===403);
  process.env.GREENPLUS_REQUIRE_STAFF_MFA='false';const key=base32(Buffer.from('12345678901234567890'));u.mfa_secret=seal(key);
  await assert.rejects(enforceTotp(dbFor(u),'id','manager',''),e=>e.status===401&&needsOtp(e.status,e.message));
  const code=totp(key,Math.floor(Date.now()/30000));await enforceTotp(dbFor(u),'id','manager',code);
  await assert.rejects(enforceTotp(dbFor(u,false),'id','manager',code),e=>e.status===401&&needsOtp(e.status,e.message));
 }finally{if(policy===undefined)delete process.env.GREENPLUS_REQUIRE_STAFF_MFA;else process.env.GREENPLUS_REQUIRE_STAFF_MFA=policy;if(keyBefore===undefined)delete process.env.GREENPLUS_MFA_ENCRYPTION_KEY;else process.env.GREENPLUS_MFA_ENCRYPTION_KEY=keyBefore;}
});
test('three login surfaces use direct Google button and conditional OTP',()=>{
 for(const p of ['web-admin/src/components/auth/auth-screen.tsx','web-client/src/components/auth/auth-screen.tsx','web-shipper/src/app/login/page.tsx']){const s=read(p);assert.match(s,/otpRequired && <OtpField/);assert.match(s,/<AuthOptions/);assert.doesNotMatch(s,/Đăng nhập Google \/ Quên mật khẩu/);}
 const options=read('packages/support-ui/AuthOptions.tsx');assert.match(options,/href="\/api\/account-security\/google-start"/);assert.match(options,/#reset-password/);assert.match(options,/#security-settings/);
 const security=read('packages/support-ui/AccountSecurity.tsx');assert.match(security,/google-complete/);assert.match(security,/needsOtp\(response.status,data.error\)/);
});

test('verified business Admin never needs MFA, even with legacy secret and policy enabled',async()=>{
 const before=process.env.GREENPLUS_REQUIRE_STAFF_MFA,key=process.env.GREENPLUS_MFA_ENCRYPTION_KEY;
 try{
  process.env.GREENPLUS_REQUIRE_STAFF_MFA='true';delete process.env.GREENPLUS_MFA_ENCRYPTION_KEY;
  const user={user_id:'id',status:'active',roles:{role_name:'admin'},mfa_secret:null};
  const db=dbFor(user);db.rpc=()=>assert.fail('Admin must not call TOTP RPC');
  await enforceTotp(db,'id','admin');
  user.mfa_secret='legacy-encrypted-secret';
  await enforceTotp(db,'id','admin');
  await assert.rejects(enforceTotp(dbFor({...user,status:'inactive'}),'id','admin'),e=>e.status===403);
  await assert.rejects(enforceTotp(dbFor({...user,roles:{role_name:'manager'}}),'id','admin'),e=>e.status===403);
  await assert.rejects(enforceTotp(dbFor(null),'id','admin'),e=>e.status===403);
 }finally{if(before===undefined)delete process.env.GREENPLUS_REQUIRE_STAFF_MFA;else process.env.GREENPLUS_REQUIRE_STAFF_MFA=before;if(key===undefined)delete process.env.GREENPLUS_MFA_ENCRYPTION_KEY;else process.env.GREENPLUS_MFA_ENCRYPTION_KEY=key;}
});
test('authenticated Admin cannot enroll, confirm or disable MFA through shared API',async()=>{
 const old=process.env.GREENPLUS_ACCOUNT_ORIGIN;process.env.GREENPLUS_ACCOUNT_ORIGIN='http://localhost:3000';
 try{
  const u={user_id:'id',status:'active',roles:{role_name:'admin'},mfa_secret:'legacy'};
  const db={from(table){return {select(){return this},eq(){return this},is(){return this},gt(){return this},async maybeSingle(){return {data:table==='gp_sessions'?{user_id:'id',id:'session'}:u}}}},rpc(){assert.fail('No MFA RPC allowed')}};
  for(const action of ['mfa-start','mfa-confirm','mfa-disable']){
   const request=new Request('http://localhost:3000/api/account-security/'+action,{method:'POST',headers:{origin:'http://localhost:3000',cookie:'gp_admin_auth=test-session','content-type':'application/json'},body:'{}'});
   const response=await accountAction(db,'admin',request,action,{staffSurface:'admin'});
   assert.equal(response.status,403);assert.match((await response.json()).error,/not available for Admin/);
  }
 }finally{if(old===undefined)delete process.env.GREENPLUS_ACCOUNT_ORIGIN;else process.env.GREENPLUS_ACCOUNT_ORIGIN=old;}
});
test('Admin login and settings hide OTP only on the Admin surface',()=>{
 const screen=read('web-admin/src/components/auth/auth-screen.tsx');
 assert.match(screen,/currentStaffSurface === "manager" && otpRequired && <OtpField/);
 assert.match(screen,/currentStaffSurface === "manager" \? { email, password, otp } : { email, password }/);
 assert.match(read('web-admin/src/app/account-security/page.tsx'),/allowMfa={currentStaffSurface === "manager"}/);
});
