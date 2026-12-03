import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {needsOtp,loginFeedback} from '../packages/support-ui/auth-feedback.mjs';
import {enforceTotp} from '../packages/supabase-shared/src/account-actions.mjs';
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
  const u={user_id:'id',status:'active',roles:{role_name:'admin'},mfa_secret:null};
  await enforceTotp(dbFor(u),'id','admin','');
  process.env.GREENPLUS_REQUIRE_STAFF_MFA='true';await assert.rejects(enforceTotp(dbFor(u),'id','admin',''),e=>e.status===403);
  process.env.GREENPLUS_REQUIRE_STAFF_MFA='false';const key=base32(Buffer.from('12345678901234567890'));u.mfa_secret=seal(key);
  await assert.rejects(enforceTotp(dbFor(u),'id','admin',''),e=>e.status===401&&needsOtp(e.status,e.message));
  const code=totp(key,Math.floor(Date.now()/30000));await enforceTotp(dbFor(u),'id','admin',code);
  await assert.rejects(enforceTotp(dbFor(u,false),'id','admin',code),e=>e.status===401&&needsOtp(e.status,e.message));
 }finally{if(policy===undefined)delete process.env.GREENPLUS_REQUIRE_STAFF_MFA;else process.env.GREENPLUS_REQUIRE_STAFF_MFA=policy;if(keyBefore===undefined)delete process.env.GREENPLUS_MFA_ENCRYPTION_KEY;else process.env.GREENPLUS_MFA_ENCRYPTION_KEY=keyBefore;}
});
test('three login surfaces use direct Google button and conditional OTP',()=>{
 for(const p of ['web-admin/src/components/auth/auth-screen.tsx','web-client/src/components/auth/auth-screen.tsx','web-shipper/src/app/login/page.tsx']){const s=read(p);assert.match(s,/otpRequired && <OtpField/);assert.match(s,/<AuthOptions/);assert.doesNotMatch(s,/Đăng nhập Google \/ Quên mật khẩu/);}
 const options=read('packages/support-ui/AuthOptions.tsx');assert.match(options,/href="\/api\/account-security\/google-start"/);assert.match(options,/#reset-password/);assert.match(options,/#security-settings/);
 const security=read('packages/support-ui/AccountSecurity.tsx');assert.match(security,/google-complete/);assert.match(security,/needsOtp\(response.status,data.error\)/);
});
