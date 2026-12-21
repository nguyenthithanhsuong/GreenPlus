"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { GoogleButton, OtpField } from "./AuthOptions";
import { needsOtp, loginFeedback } from "./auth-feedback.mjs";
type Session = { id:string; portal:string; created_at:string; expires_at:string; device_label:string };
export type SecurityLogin = {session:{session_id:string;user_id:string;login_time:string;access_token:string};user:{user_id:string;name:string;email:string;phone:string|null;address:string|null;image_url:string|null;status:string;role_name?:string};role_name:string};
type Result={error?:string;message?:string;sessions?:Session[];current?:string;mfa?:boolean;mfaAvailable?:boolean;google?:boolean;secret?:string;uri?:string;challenge?:string}&Partial<SecurityLogin>;
function subscribeLocation(callback:()=>void){window.addEventListener('popstate',callback);return ()=>window.removeEventListener('popstate',callback);}
function googleMode(){return new URLSearchParams(window.location.search).get('google')||'';}
function serverMode(){return '';}
function GoogleCompletion({onLogin,allowMfa}:{onLogin:(data:SecurityLogin)=>void;allowMfa:boolean}) {
 const started=useRef(false);
 const [otp,setOtp]=useState('');
 const [state,setState]=useState<'checking'|'otp'|'error'|'done'>('checking');
 const [message,setMessage]=useState('');
 const [busy,setBusy]=useState(true);
 async function complete(code:string){
  setBusy(true);setMessage('');
  try {
   const response=await fetch('/api/account-security/google-complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(allowMfa?{otp:code}:{}),cache:'no-store'});
   const data:Result=await response.json();
   if(!response.ok){setState(allowMfa&&needsOtp(response.status,data.error)?'otp':'error');setMessage(loginFeedback(response.status,data.error));return;}
   if(!data.session||!data.user||!data.role_name)throw new Error('Phản hồi đăng nhập không hợp lệ');
   setState('done');onLogin(data as SecurityLogin);
  } catch {setState('error');setMessage('Không thể hoàn tất đăng nhập Google. Vui lòng đăng nhập lại.');}
  finally {setBusy(false);}
 }
 // OAuth callback creates a short-lived, portal-bound HttpOnly challenge. The
 // first POST completes login without asking for OTP unless the server requires it.
 useEffect(()=>{if(started.current)return;started.current=true;void Promise.resolve().then(()=>complete(''));},[]); // eslint-disable-line react-hooks/exhaustive-deps
 return <main className="mx-auto max-w-md space-y-5 p-6"><h1 className="text-xl font-semibold">Đăng nhập bằng Google</h1>{state==='checking'&&<p role="status">Đang xác minh tài khoản…</p>}{state==='done'&&<p role="status">Đăng nhập thành công.</p>}{message&&<p role="alert" className="text-sm text-rose-600">{message}</p>}{allowMfa&&state==='otp'&&<form className="space-y-4" onSubmit={e=>{e.preventDefault();if(!busy)void complete(otp);}}><OtpField value={otp} onChange={setOtp}/><button type="submit" disabled={busy} className="w-full rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white disabled:opacity-60">Xác minh</button></form>}{state==='error'&&<GoogleButton/>}<a className="block text-sm underline" href="/login">Về đăng nhập</a></main>;
}
export default function AccountSecurity({onLogin,allowMfa=true}:{onLogin:(data:SecurityLogin)=>void;allowMfa?:boolean}) {
 const mode=useSyncExternalStore(subscribeLocation,googleMode,serverMode);
 return mode==='complete'?<GoogleCompletion onLogin={onLogin} allowMfa={allowMfa}/>:<SecuritySettings allowMfa={allowMfa}/>;
}
function SecuritySettings({allowMfa}:{allowMfa:boolean}) {
 const [mfaAvailable,setMfaAvailable]=useState(true);
 const [email,setEmail]=useState("");const [password,setPassword]=useState("");const [newPassword,setNewPassword]=useState("");const [otp,setOtp]=useState("");const [message,setMessage]=useState("");const [busy,setBusy]=useState(false);const [sessions,setSessions]=useState<Session[]>([]);const [current,setCurrent]=useState("");const [enrollment,setEnrollment]=useState<{secret:string;challenge:string;uri:string}|null>(null);const [status,setStatus]=useState("");
 async function run(action:string,body?:Record<string,unknown>){setBusy(true);setMessage("");try{const response=await fetch('/api/account-security/'+action,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,cache:'no-store'});const data:Result=await response.json();if(!response.ok)throw Error(data.error||'Không thể thực hiện');if(action==='sessions'){setSessions(data.sessions||[]);setCurrent(data.current||'');setMfaAvailable(data.mfaAvailable!==false);setStatus(`${allowMfa&&data.mfaAvailable!==false?`2FA: ${data.mfa?'Bật':'Tắt'} · `:''}Google: ${data.google?'Đã liên kết':'Chưa liên kết'}`);}if(action==='mfa-start'&&data.secret&&data.challenge&&data.uri)setEnrollment({secret:data.secret,challenge:data.challenge,uri:data.uri});if(action==='revoke'&&body)setSessions(old=>body.id==='all'?[]:old.filter(s=>s.id!==body.id));if(action==='mfa-confirm'||action==='mfa-disable'){setEnrollment(null);setSessions([]);setStatus('Đăng nhập lại để kiểm tra trạng thái');}if(action==='reset-complete'){window.history.replaceState(null,'',window.location.pathname);setNewPassword('');}setMessage(data.message||'Đã thực hiện');}catch(error){setMessage(error instanceof Error?error.message:'Không thể thực hiện');}finally{setBusy(false);}}
 const box="rounded-lg border border-gray-300 p-4 space-y-3";const input="w-full border rounded p-2";const btn="rounded border px-3 py-2 disabled:opacity-50";
 return <main className="mx-auto max-w-2xl space-y-4 p-4"><h1 className="text-xl font-bold">Bảo mật tài khoản GreenPlus</h1><a href="/login">Về đăng nhập</a><p role="status" aria-live="polite">{message}</p>
 <section className={box}><h2 className="font-semibold">Google / Gmail</h2><p>Đăng nhập bằng Gmail đã liên kết; khách mới có thể đăng ký bằng Google. Admin và Employee dùng mật khẩu.</p><GoogleButton/><a className="block underline" href="/api/account-security/google-start?mode=link">Liên kết Gmail với tài khoản đang đăng nhập</a></section>
 <section id="reset-password" className={box}><h2 className="font-semibold">Quên mật khẩu</h2><label htmlFor="gp-security-email">Email đăng ký</label><input className={input} type="email" id="gp-security-email" value={email} onChange={e=>setEmail(e.target.value)}/><button className={btn} disabled={busy} onClick={()=>void run('reset-request',{email})}>Gửi liên kết đặt lại</button><p>Nếu vừa mở liên kết trong email, nhập mật khẩu mới (12–128 ký tự).</p><label htmlFor="gp-security-new-password">Mật khẩu mới</label><input className={input} id="gp-security-new-password" type="password" autoComplete="new-password" value={newPassword} onChange={e=>setNewPassword(e.target.value)}/><button className={btn} disabled={busy} onClick={()=>void run('reset-complete',{token:new URLSearchParams(window.location.hash.slice(1)).get('reset'),password:newPassword})}>Đặt lại mật khẩu</button></section>
 <section id="security-settings" className={box}><h2 className="font-semibold">Phiên đăng nhập{allowMfa&&mfaAvailable?" & 2FA":""}</h2><button className={btn} disabled={busy} onClick={()=>void run('sessions')}>Tải phiên đăng nhập</button><p>{status}</p>{sessions.map(s=><div key={s.id} className="border-t py-2"><p>{s.portal} · {s.device_label}{s.id===current?' (Phiên này)':''}</p><p>{new Date(s.created_at).toLocaleString('vi-VN')} – {new Date(s.expires_at).toLocaleString('vi-VN')}</p><button className={btn} disabled={busy} onClick={()=>void run('revoke',{id:s.id})}>Thu hồi phiên</button></div>)}<button className={btn} disabled={busy} onClick={()=>{if(window.confirm('Thu hồi mọi phiên đăng nhập?'))void run('revoke',{id:'all'});}}>Thu hồi tất cả</button>{allowMfa&&mfaAvailable&&<><label htmlFor="gp-security-password">Mật khẩu hiện tại</label><input className={input} id="gp-security-password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/><button className={btn} disabled={busy} onClick={()=>void run('mfa-start',{password})}>Thiết lập 2FA</button>{enrollment&&<div><p>Nhập khóa vào ứng dụng xác thực TOTP (Google Authenticator, Microsoft Authenticator…):</p><code className="break-all">{enrollment.secret}</code><p>Dùng mã 6 chữ số từ ứng dụng vào ô xác thực bên dưới.</p><button className={btn} disabled={busy||!/^\d{6}$/.test(otp)} onClick={()=>void run('mfa-confirm',{challenge:enrollment.challenge,otp})}>Xác nhận 2FA</button></div>}<label htmlFor="gp-security-otp">Mã xác thực khi thiết lập hoặc tắt 2FA</label><input id="gp-security-otp" className={input} value={otp} onChange={e=>setOtp(e.target.value.replace(/[^0-9]/g,'').slice(0,6))} inputMode="numeric" maxLength={6} autoComplete="one-time-code"/><button className={btn} disabled={busy||!/^\d{6}$/.test(otp)} onClick={()=>void run('mfa-disable',{password,otp})}>Tắt 2FA</button></>}</section></main>;
}
