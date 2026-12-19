"use client";

export function OtpField({value,onChange}:{value:string;onChange:(value:string)=>void}) {
  return <div className="space-y-2">
    <label htmlFor="gp-otp" className="block text-sm font-medium">Xác thực hai bước</label>
    <p className="text-xs opacity-80">Nhập mã 6 chữ số trong ứng dụng xác thực của bạn.</p>
    <input id="gp-otp" className="w-full rounded-xl border border-slate-300 bg-transparent px-4 py-3 text-center text-lg tracking-[0.3em] focus:ring-2 focus:ring-emerald-500" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" required value={value} onChange={e=>onChange(e.target.value.replace(/[^0-9]/g, '').slice(0,6))} />
  </div>;
}
export function GoogleButton({register=false}:{register?:boolean}) {
  return <a href="/api/account-security/google-start" className="flex min-h-12 w-full items-center justify-center gap-3 rounded-2xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.2H24v8h11a9.4 9.4 0 0 1-4.1 6.2v5.2h6.7c3.9-3.6 6-8.8 6-15.2Z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.6-4.9l-6.7-5.2c-1.9 1.3-4.2 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.7v5.4A20 20 0 0 0 24 44Z"/><path fill="#FBBC05" d="M12.6 27.5a12 12 0 0 1 0-7V15H5.7a20 20 0 0 0 0 18l6.9-5.5Z"/><path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.9-5.9A19.2 19.2 0 0 0 24 4 20 20 0 0 0 5.7 15l6.9 5.5C14.2 15.6 18.7 12 24 12Z"/></svg>
    {register ? 'Đăng ký bằng Google' : 'Đăng nhập bằng Google'}
  </a>;
}
export function AuthOptions({managerOnly=false,allowGoogle=true}:{managerOnly?:boolean;allowGoogle?:boolean}) {
  return <div className="mt-4 space-y-3">
    {allowGoogle && <><div className="flex items-center gap-3 text-xs opacity-70"><span className="h-px flex-1 bg-current opacity-25"/>hoặc<span className="h-px flex-1 bg-current opacity-25"/></div>
    <GoogleButton/></>}
    {managerOnly && <p className="text-center text-xs opacity-80">Google dành cho tài khoản Quản lý đã liên kết. Admin và Nhân viên dùng mật khẩu.</p>}
    <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm font-medium"><a className="text-emerald-700 underline underline-offset-4" href="/account-security#reset-password">Quên mật khẩu?</a><a className="text-emerald-700 underline underline-offset-4" href="/account-security#security-settings">Bảo mật tài khoản</a></div>
  </div>;
}
