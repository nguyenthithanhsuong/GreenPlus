"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Link2,
  Mail,
  MonitorSmartphone,
  ShieldCheck,
} from "lucide-react";
import { GoogleButton, OtpField } from "../../../../packages/support-ui/AuthOptions";
import { needsOtp, loginFeedback } from "../../../../packages/support-ui/auth-feedback.mjs";
import type { SecurityLogin } from "../../../../packages/support-ui/AccountSecurity";
import NavigationBar from "../../dashboard/components/NavigationBar";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import styles from "./CustomerAccountSecurity.module.css";

type Session = {
  id: string;
  portal: string;
  created_at: string;
  expires_at: string;
  device_label: string;
};

type Result = {
  error?: string;
  message?: string;
  sessions?: Session[];
  current?: string;
  mfa?: boolean;
  google?: boolean;
  secret?: string;
  uri?: string;
  challenge?: string;
} & Partial<SecurityLogin>;

function subscribeLocation(callback: () => void) {
  window.addEventListener("popstate", callback);
  return () => window.removeEventListener("popstate", callback);
}

function googleMode() {
  return new URLSearchParams(window.location.search).get("google") || "";
}

function serverMode() {
  return "";
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function GoogleCompletion({ onLogin }: { onLogin: (data: SecurityLogin) => void }) {
  const started = useRef(false);
  const [otp, setOtp] = useState("");
  const [state, setState] = useState<"checking" | "otp" | "error" | "done">("checking");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);

  async function complete(code: string) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/account-security/google-complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otp: code }),
        cache: "no-store",
      });
      const data: Result = await response.json();
      if (!response.ok) {
        setState(needsOtp(response.status, data.error) ? "otp" : "error");
        setMessage(loginFeedback(response.status, data.error));
        return;
      }
      if (!data.session || !data.user || !data.role_name) {
        throw new Error("Phản hồi đăng nhập không hợp lệ");
      }
      setState("done");
      onLogin(data as SecurityLogin);
    } catch {
      setState("error");
      setMessage("Không thể hoàn tất đăng nhập Google. Vui lòng đăng nhập lại.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void Promise.resolve().then(() => complete(""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={styles.page}>
      <main className={styles.completionMain}>
        <h1 className={styles.cardTitle}>Đăng nhập bằng Google</h1>
        {state === "checking" ? (
          <p className={styles.desc} role="status">
            Đang xác minh tài khoản…
          </p>
        ) : null}
        {state === "done" ? (
          <p className={styles.notice} role="status">
            Đăng nhập thành công.
          </p>
        ) : null}
        {message ? (
          <p role="alert" className={`${styles.notice} ${styles.noticeError}`}>
            {message}
          </p>
        ) : null}
        {state === "otp" ? (
          <form
            className={styles.field}
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) void complete(otp);
            }}
          >
            <OtpField value={otp} onChange={setOtp} />
            <button type="submit" disabled={busy} className={styles.primaryBtn}>
              Xác minh
            </button>
          </form>
        ) : null}
        {state === "error" ? <GoogleButton /> : null}
        <Link className={styles.secondaryBtn} href="/login">
          Về trang đăng nhập
        </Link>
      </main>
    </div>
  );
}

export default function CustomerAccountSecurity({
  onLogin,
}: {
  onLogin: (data: SecurityLogin) => void;
}) {
  const mode = useSyncExternalStore(subscribeLocation, googleMode, serverMode);
  if (mode === "complete") {
    return <GoogleCompletion onLogin={onLogin} />;
  }
  return <SecurityWorkspace />;
}

function SecurityWorkspace() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [current, setCurrent] = useState("");
  const [mfaEnabled, setMfaEnabled] = useState<boolean | null>(null);
  const [googleLinked, setGoogleLinked] = useState<boolean | null>(null);
  const [enrollment, setEnrollment] = useState<{
    secret: string;
    challenge: string;
    uri: string;
  } | null>(null);

  const run = useCallback(
    async (action: string, body?: Record<string, unknown>, silent = false) => {
      setBusy(true);
      if (!silent) {
        setMessage("");
        setIsError(false);
      }
      try {
        const response = await fetch("/api/account-security/" + action, {
          method: body ? "POST" : "GET",
          headers: body ? { "Content-Type": "application/json" } : undefined,
          body: body ? JSON.stringify(body) : undefined,
          cache: "no-store",
        });
        const data: Result = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Không thể thực hiện yêu cầu.");
        }

        if (action === "sessions") {
          setSessions(data.sessions || []);
          setCurrent(data.current || "");
          setMfaEnabled(Boolean(data.mfa));
          setGoogleLinked(Boolean(data.google));
          setSessionsLoaded(true);
        }
        if (action === "mfa-start" && data.secret && data.challenge && data.uri) {
          setEnrollment({
            secret: data.secret,
            challenge: data.challenge,
            uri: data.uri,
          });
        }
        if (action === "revoke" && body) {
          setSessions((old) =>
            body.id === "all" ? [] : old.filter((s) => s.id !== body.id),
          );
        }
        if (action === "mfa-confirm" || action === "mfa-disable") {
          setEnrollment(null);
          setMfaEnabled(action === "mfa-confirm");
          setOtp("");
        }
        if (action === "reset-complete") {
          window.history.replaceState(null, "", window.location.pathname);
          setNewPassword("");
        }

        if (!silent) {
          setIsError(false);
          setMessage(data.message || "Đã cập nhật thành công.");
        }
      } catch (error) {
        if (!silent) {
          setIsError(true);
          setMessage(
            error instanceof Error ? error.message : "Không thể thực hiện yêu cầu.",
          );
        }
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  useEffect(() => {
    void run("sessions", undefined, true);
  }, [run]);

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <StorefrontPageHeader
          title="Bảo mật & Phiên đăng nhập"
          description="Quản lý thiết bị đang đăng nhập, xác thực hai lớp và liên kết tài khoản Google."
          backHref="/profile"
          backLabel="Quay lại Hồ sơ"
        />

        <main className={styles.main}>
          {message ? (
            <div
              role={isError ? "alert" : "status"}
              aria-live="polite"
              className={`${styles.notice} ${isError ? styles.noticeError : ""}`}
            >
              {isError ? (
                <AlertCircle size={17} aria-hidden="true" />
              ) : (
                <CheckCircle2 size={17} aria-hidden="true" />
              )}
              <span>{message}</span>
            </div>
          ) : null}

          <div className={styles.grid}>
            <section id="security-settings" className={styles.card}>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <span className={styles.cardIcon} aria-hidden="true">
                    <MonitorSmartphone size={19} />
                  </span>
                  <h2 className={styles.cardTitle}>Phiên đăng nhập</h2>
                </div>
                {sessions.length > 0 ? (
                  <button
                    type="button"
                    className={styles.dangerBtn}
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm("Đăng xuất khỏi tất cả các thiết bị?")) {
                        void run("revoke", { id: "all" });
                      }
                    }}
                  >
                    Đăng xuất tất cả
                  </button>
                ) : null}
              </div>

              {sessionsLoaded ? (
                <div className={styles.statusRow}>
                  <span
                    className={`${styles.pill} ${mfaEnabled ? styles.pillActive : ""}`}
                  >
                    Xác thực 2 lớp: {mfaEnabled ? "Đang bật" : "Chưa bật"}
                  </span>
                  <span
                    className={`${styles.pill} ${googleLinked ? styles.pillActive : ""}`}
                  >
                    Google: {googleLinked ? "Đã liên kết" : "Chưa liên kết"}
                  </span>
                </div>
              ) : null}

              {!sessionsLoaded && busy ? (
                <p className={styles.desc}>Đang tải danh sách thiết bị...</p>
              ) : sessions.length === 0 ? (
                <p className={styles.desc}>
                  Chưa có phiên đăng nhập nào để hiển thị.
                </p>
              ) : (
                <div className={styles.sessionList}>
                  {sessions.map((s) => (
                    <div key={s.id} className={styles.sessionItem}>
                      <div className={styles.sessionInfo}>
                        <p className={styles.sessionDevice}>
                          {s.device_label || "Trình duyệt web"}
                          {s.id === current ? " · Thiết bị này" : ""}
                        </p>
                        <p className={styles.sessionMeta}>
                          Đăng nhập: {formatDate(s.created_at)}
                        </p>
                      </div>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        disabled={busy}
                        onClick={() => void run("revoke", { id: s.id })}
                      >
                        Đăng xuất
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className={styles.card}>
              <div className={styles.cardTitleGroup}>
                <span className={styles.cardIcon} aria-hidden="true">
                  <ShieldCheck size={19} />
                </span>
                <h2 className={styles.cardTitle}>Xác thực hai lớp (2FA)</h2>
              </div>
              <p className={styles.desc}>
                Bảo vệ tài khoản bằng mã 6 chữ số từ ứng dụng xác thực như Google Authenticator hoặc Microsoft Authenticator.
              </p>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="gp-security-password">
                  Mật khẩu hiện tại
                </label>
                <input
                  id="gp-security-password"
                  className={styles.input}
                  type="password"
                  autoComplete="current-password"
                  placeholder="Nhập mật khẩu để bật hoặc tắt 2FA"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>

              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={busy || !password}
                  onClick={() => void run("mfa-start", { password })}
                >
                  Thiết lập 2FA
                </button>
              </div>

              {enrollment ? (
                <div className={styles.secretBox}>
                  <p className={styles.desc}>
                    Nhập mã bí mật bên dưới vào ứng dụng xác thực của bạn, sau đó điền mã 6 chữ số vào ô xác nhận:
                  </p>
                  <code className={styles.secretCode}>{enrollment.secret}</code>
                </div>
              ) : null}

              <div className={styles.divider} />

              <div className={styles.field}>
                <label className={styles.label} htmlFor="gp-security-otp">
                  Mã xác thực 6 chữ số
                </label>
                <input
                  id="gp-security-otp"
                  className={styles.input}
                  value={otp}
                  onChange={(e) =>
                    setOtp(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))
                  }
                  placeholder="Nhập 6 chữ số từ ứng dụng"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="one-time-code"
                />
              </div>

              <div className={styles.actions}>
                {enrollment ? (
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={busy || !/^\d{6}$/.test(otp)}
                    onClick={() =>
                      void run("mfa-confirm", {
                        challenge: enrollment.challenge,
                        otp,
                      })
                    }
                  >
                    Xác nhận bật 2FA
                  </button>
                ) : null}
                <button
                  type="button"
                  className={styles.dangerBtn}
                  disabled={busy || !/^\d{6}$/.test(otp) || !password}
                  onClick={() => void run("mfa-disable", { password, otp })}
                >
                  Tắt 2FA
                </button>
              </div>
            </section>

            <section className={styles.card}>
              <div className={styles.cardTitleGroup}>
                <span className={styles.cardIcon} aria-hidden="true">
                  <Link2 size={19} />
                </span>
                <h2 className={styles.cardTitle}>Liên kết tài khoản Google</h2>
              </div>
              <p className={styles.desc}>
                Liên kết Gmail để đăng nhập nhanh vào GreenPlus chỉ với một chạm mà không cần nhập mật khẩu.
              </p>
              <div className={styles.googleWrap}>
                <GoogleButton />
              </div>
              <div className={styles.actions}>
                {/* OAuth redirect must perform a full navigation to the API route. */}
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                <a
                  className={styles.secondaryBtn}
                  href="/api/account-security/google-start?mode=link"
                >
                  Liên kết Gmail với tài khoản hiện tại
                </a>
              </div>
            </section>

            <section id="reset-password" className={styles.card}>
              <div className={styles.cardTitleGroup}>
                <span className={styles.cardIcon} aria-hidden="true">
                  <Mail size={19} />
                </span>
                <h2 className={styles.cardTitle}>Đặt lại mật khẩu qua email</h2>
              </div>
              <p className={styles.desc}>
                Nhận liên kết khôi phục mật khẩu qua email đã đăng ký tài khoản.
              </p>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="gp-security-email">
                  Email đăng ký
                </label>
                <input
                  id="gp-security-email"
                  className={styles.input}
                  type="email"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={busy || !email.trim()}
                  onClick={() => void run("reset-request", { email })}
                >
                  Gửi liên kết đặt lại
                </button>
              </div>

              <div className={styles.divider} />

              <div className={styles.field}>
                <label
                  className={styles.label}
                  htmlFor="gp-security-new-password"
                >
                  Mật khẩu mới (khi mở từ liên kết email)
                </label>
                <input
                  id="gp-security-new-password"
                  className={styles.input}
                  type="password"
                  autoComplete="new-password"
                  placeholder="Tối thiểu 12 ký tự"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>

              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={busy || !newPassword}
                  onClick={() =>
                    void run("reset-complete", {
                      token: new URLSearchParams(
                        window.location.hash.slice(1),
                      ).get("reset"),
                      password: newPassword,
                    })
                  }
                >
                  <KeyRound size={15} aria-hidden="true" />
                  <span>Cập nhật mật khẩu mới</span>
                </button>
              </div>
            </section>
          </div>
        </main>

        <NavigationBar />
      </div>
    </div>
  );
}
