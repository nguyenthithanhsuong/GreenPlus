"use client";

import { verifyLoginSession } from "../../../../packages/support-ui/verify-login-session.mjs";
import {
  AuthOptions,
  OtpField,
} from "../../../../packages/support-ui/AuthOptions";
import {
  needsOtp,
  loginFeedback,
} from "../../../../packages/support-ui/auth-feedback.mjs";

import { type FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useShipperPwa } from "../PwaRegister";
import {
  AlertCircle,
  ArrowRight,
  MapPin,
  PackageCheck,
  Store,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Truck,
} from "lucide-react";
import styles from "./login.module.css";

export default function ShipperLogin() {
  const { online } = useShipperPwa();
  const locked = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [otpRequired, setOtpRequired] = useState(false);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    if (!online) {
      setError("Đang mất kết nối. Hãy kết nối mạng rồi đăng nhập lại.");
      return;
    }
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/sign-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password, otp }),
        signal: AbortSignal.timeout(60000),
      });
      const data = await response.json();
      if (!mounted.current) return;
      if (!response.ok) {
        if (needsOtp(response.status, data.error)) setOtpRequired(true);
        const feedback =
          response.status === 401 && !needsOtp(response.status, data.error)
            ? "Email hoặc mật khẩu chưa đúng. Hãy kiểm tra và thử lại."
            : loginFeedback(response.status, data.error);
        throw new Error(feedback);
      }
      await verifyLoginSession("/api/auth/me", data?.user?.user_id, response);
      if (mounted.current) window.location.assign("/");
    } catch (e) {
      if (mounted.current)
        setError(
          e instanceof TypeError ||
            (e instanceof Error && e.name === "TimeoutError")
            ? "Chưa kết nối được máy chủ. Hãy kiểm tra mạng và thử đăng nhập lại."
            : e instanceof Error
              ? e.message
              : "Không thể đăng nhập. Vui lòng thử lại.",
        );
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <main className={styles.page}>
      <div className={styles.surface}>
        <header className={styles.header}>
          <div className={styles.brand}>
            <Image
              src="/greenplus.ico"
              alt=""
              width={32}
              height={32}
              unoptimized
            />
            <span className={styles.brandText}>
              <strong>GreenPlus</strong>
              <small>SHIPPER</small>
            </span>
          </div>

          <span className={styles.headerLink}><Truck size={17} aria-hidden="true" /> Giao vận</span>
        </header>
        <div className={styles.content}>
          <section className={styles.welcome} aria-label="Không gian giao hàng GreenPlus">
            <p className={styles.eyebrow}><Truck size={16} aria-hidden="true" /> Cùng bạn trên từng chuyến giao</p>
            <h1 className={styles.title}>Sẵn sàng cho<br />chuyến giao mới.</h1>
            <p className={styles.subtitle}>Nhận nhiệm vụ rõ ràng. Theo dõi từng bước. Kết nối đúng người khi cần hỗ trợ.</p>
            <div className={styles.illustration} aria-hidden="true">
              <span className={styles.orbit} />
              <div className={styles.routeLine} />
              <span className={styles.routeStart}><Store size={27} /><small>Cửa hàng</small></span>
              <span className={styles.routeEnd}><MapPin size={27} /><small>Khách hàng</small></span>
              <div className={styles.routeTruck}><Truck size={55} strokeWidth={1.4} /></div>
              <span className={styles.visualNote}><PackageCheck size={17} /> Mỗi chuyến giao, thêm kết nối</span>
            </div>
            <div className={styles.benefits}>
              <span><PackageCheck size={18} aria-hidden="true" /> Rõ từng nhiệm vụ</span>
              <span><ShieldCheck size={18} aria-hidden="true" /> Đúng quyền, đúng đơn</span>
            </div>
          </section>
          <section className={styles.card} aria-label="Đăng nhập Shipper">
            <div className={styles.cardHeader}>
              <p className={styles.kicker}>GREENPLUS SHIPPER</p>
              <h2 className={styles.cardTitle}>Chào mừng trở lại</h2>
              <p className={styles.cardDescription}>Đăng nhập để xem và xử lý các đơn được phân công.</p>
            </div>
            <form className={styles.form} onSubmit={submit}>
              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="email">
                  Email tài khoản
                </label>
                <div className={styles.field}>
                  <Mail
                    className={styles.fieldIcon}
                    size={19}
                    aria-hidden="true"
                  />
                  <input
                    id="email"
                    disabled={busy}
                    maxLength={254}
                    autoCapitalize="none"
                    spellCheck={false}
                    className={styles.input}
                    type="email"
                    autoComplete="username"
                    placeholder="shipper@example.com"
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      setOtpRequired(false);
                      setOtp("");
                    }}
                    required
                  />
                </div>
              </div>
              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="password">
                  Mật khẩu
                </label>
                <div className={styles.field}>
                  <LockKeyhole
                    className={styles.fieldIcon}
                    size={19}
                    aria-hidden="true"
                  />
                  <input
                    id="password"
                    disabled={busy}
                    maxLength={1024}
                    className={styles.input}
                    type={visible ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setOtpRequired(false);
                      setOtp("");
                    }}
                    required
                  />
                  <button
                    type="button"
                    className={styles.visibilityButton}
                    disabled={busy}
                    onClick={() => setVisible((value) => !value)}
                    aria-label={visible ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                    aria-pressed={visible}
                  >
                    {visible ? (
                      <EyeOff size={20} aria-hidden="true" />
                    ) : (
                      <Eye size={20} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
              {error && (
                <p role="alert" className={styles.alert}>
                  <AlertCircle size={19} aria-hidden="true" />
                  <span>{error}</span>
                </p>
              )}
              {otpRequired && <OtpField value={otp} onChange={setOtp} />}
              <button
                className={styles.submit}
                type="submit"
                disabled={
                  busy || !online || (otpRequired && !/^\d{6}$/.test(otp))
                }
              >
                {busy ? (
                  <LoaderCircle
                    className={styles.spinner}
                    size={18}
                    aria-hidden="true"
                  />
                ) : (
                  <LockKeyhole size={18} aria-hidden="true" />
                )}
                <span>{busy ? "Đang xác thực..." : "Đăng nhập"}</span>
              </button>
            </form>
            <div className={styles.authExtras}><AuthOptions /></div>
            <p className={styles.footnote}><ShieldCheck size={16} aria-hidden="true" /><span>Dành cho nhân viên giao hàng đã được cấp quyền.</span></p>
            <Link href="/install?returnTo=/login" className={styles.installLink}>Cài ứng dụng Shipper <ArrowRight size={16} aria-hidden="true" /></Link>
          </section>
        </div>
        <p className={styles.footer}>GreenPlus Shipper · Đồng hành trên từng chuyến giao.</p>
      </div>
    </main>
  );
}
