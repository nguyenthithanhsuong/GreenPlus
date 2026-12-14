"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Link2,
  LoaderCircle,
  LogOut,
  Mail,
  MonitorSmartphone,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import {
  GoogleButton,
  OtpField,
} from "../../../../packages/support-ui/AuthOptions";
import {
  needsOtp,
  loginFeedback,
} from "../../../../packages/support-ui/auth-feedback.mjs";
import ShipperShell from "../shared/ShipperShell";
import Modal from "../shared/Modal";
import ui from "./Profile.module.css";
import styles from "./ShipperAccountSecurity.module.css";

type Session = {
  id: string;
  portal: string;
  created_at: string;
  expires_at: string;
  device_label: string;
};
type Result = {
  error?: string;
  sessions?: Session[];
  current?: string;
  mfa?: boolean;
  google?: boolean;
  secret?: string;
  challenge?: string;
  session?: object;
  user?: object;
  role_name?: string;
};
type Enrollment = { secret: string; challenge: string };
type Access = "loading" | "signed-in" | "guest" | "unavailable" | "reauth";
function subscribeLocation(callback: () => void) {
  window.addEventListener("popstate", callback);
  window.addEventListener("hashchange", callback);
  return () => {
    window.removeEventListener("popstate", callback);
    window.removeEventListener("hashchange", callback);
  };
}
function locationSnapshot() {
  return window.location.search + window.location.hash;
}
const serverSnapshot = () => "";
function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
function errorText(error: string | undefined, status: number) {
  const messages: Record<string, string> = {
    "Login required": "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.",
    "Account denied": "Tài khoản không có quyền sử dụng chức năng này.",
    "Reset email not configured":
      "Chức năng gửi email chưa được cấu hình. Hãy liên hệ quản lý để được hỗ trợ.",
    "Invalid or expired reset token":
      "Liên kết đã hết hạn hoặc không hợp lệ. Hãy yêu cầu một liên kết mới.",
    "Invalid token or password (12–128 characters)":
      "Liên kết không hợp lệ hoặc mật khẩu chưa đủ 12–128 ký tự.",
    "MFA already enabled":
      "Tài khoản đã bật xác thực hai lớp. Hãy tải lại trạng thái.",
    "MFA not enabled":
      "Tài khoản chưa bật xác thực hai lớp. Hãy tải lại trạng thái.",
    "Invalid MFA code":
      "Mã xác thực chưa đúng hoặc đã hết hạn. Hãy nhập mã mới từ ứng dụng.",
    "Enrollment expired":
      "Phiên thiết lập đã hết hạn. Hãy bắt đầu thiết lập lại.",
    "Invalid password": "Mật khẩu hiện tại chưa đúng.",
    "Invalid credentials": "Mật khẩu hiện tại chưa đúng.",
    "Current password invalid (use password reset for Google-only account)":
      "Mật khẩu hiện tại chưa đúng. Nếu tài khoản chỉ dùng Google, hãy đặt lại mật khẩu qua email.",
    "MFA code required or invalid":
      "Mã xác thực chưa đúng hoặc đã hết hạn. Hãy nhập mã mới từ ứng dụng.",
    "MFA code already used":
      "Mã xác thực đã được dùng. Hãy chờ mã mới từ ứng dụng.",
  };
  return (
    messages[error || ""] ||
    (status === 429
      ? "Bạn thao tác quá nhanh. Hãy chờ một lát rồi thử lại."
      : "Chưa thực hiện được thao tác. Hãy kiểm tra kết nối và thử lại.")
  );
}
export default function ShipperAccountSecurity() {
  const location = useSyncExternalStore(
    subscribeLocation,
    locationSnapshot,
    serverSnapshot,
  );
  return new URLSearchParams(location.split("#")[0]).get("google") ===
    "complete" ? (
    <GoogleCompletion />
  ) : (
    <SecurityWorkspace
      hasReset={new URLSearchParams(location.split("#")[1] || "").has("reset")}
    />
  );
}
function GuestFrame({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main className={styles.guest}>
      <Link href="/login" className={styles.brand}>
        GreenPlus <span>SHIPPER</span>
      </Link>
      <h1>{title}</h1>
      {children}
    </main>
  );
}
function GoogleCompletion() {
  const router = useRouter();
  const mounted = useMounted();
  const started = useRef(false),
    locked = useRef(false);
  const [otp, setOtp] = useState("");
  const [state, setState] = useState<"checking" | "otp" | "error" | "done">(
    "checking",
  );
  const [busy, setBusy] = useState(true),
    [message, setMessage] = useState("");
  async function complete(code: string) {
    if (locked.current || !mounted.current) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/account-security/google-complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otp: code }),
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
      });
      const data: Result = await response.json();
      if (!mounted.current) return;
      if (!response.ok) {
        setState(needsOtp(response.status, data.error) ? "otp" : "error");
        setMessage(loginFeedback(response.status, data.error));
        return;
      }
      if (!data.session || !data.user || !data.role_name)
        throw new Error("Invalid response");
      setState("done");
      router.replace("/");
      router.refresh();
    } catch {
      if (!mounted.current) return;
      setState("error");
      setMessage(
        "Chưa hoàn tất đăng nhập Google. Hãy đăng nhập lại để kiểm tra.",
      );
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void Promise.resolve().then(() => complete(""));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <GuestFrame title="Đăng nhập bằng Google">
      <div className={`${ui.card} ${styles.forms}`}>
        {(state === "checking" || state === "done") && (
          <p role="status">
            {state === "done"
              ? "Đăng nhập thành công…"
              : "Đang xác minh tài khoản…"}
          </p>
        )}
        {message && (
          <p role="alert" className="gp-alert">
            {message}
          </p>
        )}
        {state === "otp" && (
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault();
              void complete(otp);
            }}
          >
            <OtpField value={otp} onChange={setOtp} />
            <button
              className="gp-primary-button"
              disabled={busy || !/^\d{6}$/.test(otp)}
            >
              Xác minh
            </button>
          </form>
        )}
        {state === "error" && <GoogleButton />}
        <Link className={styles.back} href="/login">
          <ArrowLeft size={17} aria-hidden="true" /> Về đăng nhập
        </Link>
      </div>
    </GuestFrame>
  );
}

function SecurityWorkspace({ hasReset }: { hasReset: boolean }) {
  const mounted = useMounted();
  const [access, setAccess] = useState<Access>("loading");
  const [sessions, setSessions] = useState<Session[]>([]),
    [current, setCurrent] = useState("");
  const [mfa, setMfa] = useState(false),
    [google, setGoogle] = useState(false);
  const [pending, setPending] = useState("");
  const [feedback, setFeedback] = useState<{
    error: boolean;
    text: string;
  } | null>(null);
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [newPassword, setNewPassword] = useState(""),
    [otp, setOtp] = useState("");
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [confirmation, setConfirmation] = useState<{
    kind: "revoke" | "mfa-disable";
    id?: string;
    label: string;
  } | null>(null);
  const locked = useRef(false);
  const feedbackRef = useRef<HTMLDivElement>(null);
  function applySessions(data: Result) {
    setSessions(data.sessions || []);
    setCurrent(data.current || "");
    setMfa(!!data.mfa);
    setGoogle(!!data.google);
    setAccess("signed-in");
  }
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      try {
        const response = await fetch("/api/account-security/sessions", {
          cache: "no-store",
          signal: controller.signal,
        });
        const data: Result = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          setAccess("guest");
          return;
        }
        if (!response.ok)
          throw new Error(errorText(data.error, response.status));
        applySessions(data);
      } catch (e) {
        if (!controller.signal.aborted) {
          setAccess("unavailable");
          setFeedback({
            error: true,
            text:
              e instanceof Error
                ? e.message
                : "Không tải được trạng thái bảo mật.",
          });
        }
      }
    });
    return () => controller.abort();
  }, []);
  async function run(action: string, body?: Record<string, unknown>) {
    if (locked.current || !mounted.current) return;
    locked.current = true;
    setPending(action);
    setFeedback(null);
    try {
      const response = await fetch("/api/account-security/" + action, {
        method: body ? "POST" : "GET",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
      });
      const data: Result = await response.json();
      if (!mounted.current) return;
      if (!response.ok) {
        if (data.error === "Login required") {
          setAccess("reauth");
          setPassword("");
          setOtp("");
          setEnrollment(null);
        }
        throw new Error(errorText(data.error, response.status));
      }
      let text = "Đã thực hiện.";
      if (action === "sessions") {
        applySessions(data);
        text = "Đã tải lại trạng thái bảo mật.";
      }
      if (action === "mfa-start") {
        if (!data.secret || !data.challenge)
          throw new Error("Không tải được khóa xác thực. Hãy thiết lập lại.");
        setEnrollment({ secret: data.secret, challenge: data.challenge });
        setOtp("");
        setPassword("");
        text = "Nhập khóa vào ứng dụng xác thực, sau đó xác nhận mã 6 chữ số.";
      }
      if (action === "mfa-confirm" || action === "mfa-disable") {
        setEnrollment(null);
        setPassword("");
        setOtp("");
        setSessions([]);
        setAccess("reauth");
        text =
          action === "mfa-confirm"
            ? "Đã bật xác thực hai lớp. Hãy đăng nhập lại để tiếp tục."
            : "Đã tắt xác thực hai lớp. Hãy đăng nhập lại để tiếp tục.";
      }
      if (action === "revoke") {
        setSessions((old) =>
          body?.id === "all" ? [] : old.filter((s) => s.id !== body?.id),
        );
        if (body?.id === "all" || body?.id === current) {
          setAccess("reauth");
          setEnrollment(null);
          setPassword("");
          setOtp("");
          text = "Đã đăng xuất phiên hiện tại. Hãy đăng nhập lại để tiếp tục.";
        } else text = "Đã đăng xuất thiết bị được chọn.";
      }
      if (action === "reset-request")
        text =
          "Nếu email đủ điều kiện, hệ thống sẽ gửi liên kết đặt lại mật khẩu. Hãy kiểm tra cả thư rác.";
      if (action === "reset-complete") {
        window.history.replaceState(null, "", window.location.pathname);
        window.dispatchEvent(new Event("hashchange"));
        setNewPassword("");
        setPassword("");
        setEnrollment(null);
        setSessions([]);
        setAccess("reauth");
        text = "Đã đặt lại mật khẩu. Hãy đăng nhập bằng mật khẩu mới.";
      }
      setFeedback({ error: false, text });
      setConfirmation(null);
    } catch (e) {
      if (!mounted.current) return;
      setFeedback({
        error: true,
        text:
          e instanceof Error &&
          e.name !== "TimeoutError" &&
          e.name !== "TypeError"
            ? e.message
            : "Chưa xác nhận được kết quả. Hãy tải lại trạng thái trước khi thao tác tiếp.",
      });
      setConfirmation(null);
    } finally {
      locked.current = false;
      if (mounted.current) setPending("");
      requestAnimationFrame(() =>
        feedbackRef.current?.focus({ preventScroll: false }),
      );
    }
  }
  const busy = !!pending,
    signed = access === "signed-in" && !hasReset;
  const date = (value: string) => {
    const d = new Date(value);
    return Number.isNaN(d.getTime())
      ? "Chưa có thông tin"
      : d.toLocaleString("vi-VN");
  };
  const resetContent = (
    <>
      <p className={ui.description}>
        Nhận liên kết qua email đã đăng ký. Không cần mật khẩu hiện tại.
      </p>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          void run("reset-request", { email: email.trim() });
        }}
      >
        <label htmlFor="gp-security-email">Email đăng ký</label>
        <input
          id="gp-security-email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={busy}
        />
        <button
          className="gp-secondary-button"
          disabled={busy || !email.trim()}
        >
          {pending === "reset-request" ? "Đang gửi…" : "Gửi liên kết đặt lại"}
        </button>
      </form>
    </>
  );
  const content = (
    <div className={styles.forms} data-shipper-security>
      {signed && (
        <Link href="/profile" className={styles.back}>
          <ArrowLeft size={17} aria-hidden="true" /> Về Cá nhân
        </Link>
      )}
      {feedback && (
        <div
          ref={feedbackRef}
          tabIndex={-1}
          role={feedback.error ? "alert" : "status"}
          className={feedback.error ? "gp-alert" : "gp-success"}
        >
          {!feedback.error && <CheckCircle2 size={18} aria-hidden="true" />}
          <span>{feedback.text}</span>
        </div>
      )}
      {access === "loading" && (
        <p role="status" className={ui.description}>
          <LoaderCircle size={18} className="animate-spin inline" /> Đang kiểm
          tra phiên đăng nhập…
        </p>
      )}
      {access === "unavailable" && (
        <button
          type="button"
          className="gp-secondary-button"
          disabled={busy}
          onClick={() => void run("sessions")}
        >
          <RefreshCw size={17} /> Tải lại trạng thái
        </button>
      )}
      {access === "reauth" && (
        <Link href="/login" className="gp-primary-button">
          Đăng nhập lại
        </Link>
      )}
      <div className={styles.grid}>
        {signed && (
          <>
            <section
              id="security-settings"
              className={ui.card}
              aria-label="Thiết bị đăng nhập"
            >
              <div className={styles.cardHeading}>
                <h2 className={ui.sectionTitle}>
                  <MonitorSmartphone size={19} aria-hidden="true" /> Thiết bị
                  đăng nhập
                </h2>
                <button
                  type="button"
                  className="gp-icon-button"
                  aria-label="Tải lại phiên đăng nhập"
                  disabled={busy}
                  onClick={() => void run("sessions")}
                >
                  <RefreshCw
                    size={18}
                    className={pending === "sessions" ? "animate-spin" : ""}
                  />
                </button>
              </div>
              <p className={ui.description}>
                Các phiên còn hiệu lực của tài khoản GreenPlus. Chỉ đăng xuất
                thiết bị bạn không còn sử dụng.
              </p>
              <div className={styles.sessions}>
                {sessions.length ? (
                  sessions.map((s) => (
                    <div key={s.id} className={styles.session}>
                      <div>
                        <strong>{s.device_label || "Trình duyệt web"}</strong>
                        {s.id === current && (
                          <span className={styles.badge}>Thiết bị này</span>
                        )}
                        <p>
                          {s.portal === "shipper"
                            ? "Shipper"
                            : s.portal === "customer"
                              ? "Customer"
                              : s.portal}
                        </p>
                        <p>Đăng nhập: {date(s.created_at)}</p>
                        <p>Hết hạn: {date(s.expires_at)}</p>
                      </div>
                      <button
                        type="button"
                        className="gp-secondary-button"
                        disabled={busy}
                        aria-label={`Đăng xuất ${s.device_label || "trình duyệt"}${s.id === current ? " (thiết bị này)" : ""}`}
                        onClick={() =>
                          setConfirmation({
                            kind: "revoke",
                            id: s.id,
                            label: s.device_label || "trình duyệt web",
                          })
                        }
                      >
                        <LogOut size={16} aria-hidden="true" /> Đăng xuất
                      </button>
                    </div>
                  ))
                ) : (
                  <p className={ui.description}>Chưa có phiên để hiển thị.</p>
                )}
              </div>
              {!!sessions.length && (
                <button
                  type="button"
                  className={styles.danger}
                  disabled={busy}
                  onClick={() =>
                    setConfirmation({
                      kind: "revoke",
                      id: "all",
                      label: "tất cả thiết bị",
                    })
                  }
                >
                  Đăng xuất tất cả thiết bị
                </button>
              )}
            </section>
            <section className={ui.card} aria-label="Xác thực hai lớp">
              <h2 className={ui.sectionTitle}>
                <ShieldCheck size={19} aria-hidden="true" /> Xác thực hai lớp
              </h2>
              <span className={styles.badge}>
                {mfa ? "Đang bật" : "Chưa bật"}
              </span>
              <p className={ui.description}>
                Dùng mã 6 chữ số từ Google Authenticator hoặc Microsoft
                Authenticator để bảo vệ tài khoản.
              </p>
              <p className={ui.caption}>
                Thay đổi xác thực hai lớp sẽ yêu cầu đăng nhập lại.
              </p>
              {!enrollment && (
                <form
                  className={styles.form}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (mfa)
                      setConfirmation({
                        kind: "mfa-disable",
                        label: "xác thực hai lớp",
                      });
                    else void run("mfa-start", { password });
                  }}
                >
                  <label htmlFor="gp-security-password">
                    Mật khẩu hiện tại
                  </label>
                  <input
                    id="gp-security-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    maxLength={1024}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={busy}
                  />
                  {mfa && (
                    <>
                      <label htmlFor="gp-security-otp">
                        Mã 6 chữ số từ ứng dụng
                      </label>
                      <input
                        id="gp-security-otp"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        required
                        value={otp}
                        onChange={(e) =>
                          setOtp(
                            e.target.value.replace(/[^0-9]/g, "").slice(0, 6),
                          )
                        }
                        disabled={busy}
                      />
                    </>
                  )}
                  <button
                    className={mfa ? styles.danger : "gp-primary-button"}
                    disabled={
                      busy || !password || (mfa && !/^\d{6}$/.test(otp))
                    }
                  >
                    {pending === "mfa-start"
                      ? "Đang thiết lập…"
                      : mfa
                        ? "Tắt xác thực hai lớp"
                        : "Thiết lập xác thực hai lớp"}
                  </button>
                </form>
              )}
              {enrollment && (
                <form
                  className={styles.form}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run("mfa-confirm", {
                      challenge: enrollment.challenge,
                      otp,
                    });
                  }}
                >
                  <p className={ui.description}>
                    Thêm tài khoản trong ứng dụng xác thực bằng khóa bên dưới.
                    Giữ khóa này riêng tư.
                  </p>
                  <code className={styles.secret}>{enrollment.secret}</code>
                  <label htmlFor="gp-enroll-otp">Mã 6 chữ số từ ứng dụng</label>
                  <input
                    id="gp-enroll-otp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                    value={otp}
                    onChange={(e) =>
                      setOtp(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))
                    }
                    disabled={busy}
                  />
                  <button
                    className="gp-primary-button"
                    disabled={busy || !/^\d{6}$/.test(otp)}
                  >
                    {pending === "mfa-confirm"
                      ? "Đang xác nhận…"
                      : "Xác nhận bật xác thực hai lớp"}
                  </button>
                  <button
                    type="button"
                    className="gp-secondary-button"
                    disabled={busy}
                    onClick={() => {
                      setEnrollment(null);
                      setOtp("");
                    }}
                  >
                    Hủy thiết lập
                  </button>
                </form>
              )}
            </section>
          </>
        )}
        {access !== "loading" && (
          <section className={ui.card} aria-label="Tài khoản Google">
            <h2 className={ui.sectionTitle}>
              <Link2 size={19} aria-hidden="true" /> Tài khoản Google
            </h2>
            <p className={ui.description}>
              {signed
                ? google
                  ? "Đã liên kết Google với tài khoản của bạn."
                  : "Liên kết tài khoản Google để đăng nhập thuận tiện hơn."
                : "Đăng nhập bằng tài khoản Google đã liên kết với GreenPlus."}
            </p>
            {signed ? (
              !google && (
                // OAuth must perform a full navigation to the API redirect.
                // eslint-disable-next-line @next/next/no-html-link-for-pages
                <a
                  className={styles.oauth}
                  href="/api/account-security/google-start?mode=link"
                >
                  Liên kết tài khoản Google
                </a>
              )
            ) : (
              <div className={styles.oauth}>
                <GoogleButton />
              </div>
            )}
          </section>
        )}
        {access !== "loading" && (
          <section
            id="reset-password"
            className={ui.card}
            aria-label="Khôi phục mật khẩu"
          >
            <h2 className={ui.sectionTitle}>
              <Mail size={19} aria-hidden="true" /> Khôi phục mật khẩu
            </h2>
            {hasReset && (
              <form
                className={styles.form}
                onSubmit={(e) => {
                  e.preventDefault();
                  void run("reset-complete", {
                    token: new URLSearchParams(
                      window.location.hash.slice(1),
                    ).get("reset"),
                    password: newPassword,
                  });
                }}
              >
                <p className={ui.description}>
                  Bạn đang mở liên kết khôi phục. Mật khẩu mới cần từ 12 đến 128
                  ký tự.
                </p>
                <label htmlFor="gp-security-new-password">Mật khẩu mới</label>
                <input
                  id="gp-security-new-password"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  disabled={busy}
                />
                <button
                  className="gp-primary-button"
                  disabled={busy || newPassword.length < 12}
                >
                  <KeyRound size={17} aria-hidden="true" />{" "}
                  {pending === "reset-complete"
                    ? "Đang cập nhật…"
                    : "Đặt lại mật khẩu"}
                </button>
              </form>
            )}
            {signed || hasReset ? (
              <details>
                <summary>
                  {hasReset
                    ? "Yêu cầu liên kết mới"
                    : "Gửi liên kết đặt lại qua email"}
                </summary>
                {resetContent}
              </details>
            ) : (
              resetContent
            )}
          </section>
        )}
      </div>
      {!signed && access !== "loading" && (
        <Link className={styles.back} href="/login">
          <ArrowLeft size={17} aria-hidden="true" /> Về đăng nhập
        </Link>
      )}
      {confirmation && (
        <Modal
          title={
            confirmation.kind === "revoke"
              ? "Xác nhận đăng xuất thiết bị"
              : "Tắt xác thực hai lớp?"
          }
          description="Kiểm tra trước khi xác nhận"
          icon={ShieldCheck}
          onClose={() => {
            if (!locked.current) setConfirmation(null);
          }}
          footer={
            <>
              <button
                type="button"
                className="gp-secondary-button"
                disabled={busy}
                onClick={() => setConfirmation(null)}
              >
                Hủy
              </button>
              <button
                type="button"
                className="gp-danger-button"
                disabled={busy}
                onClick={() =>
                  void run(
                    confirmation.kind,
                    confirmation.kind === "revoke"
                      ? { id: confirmation.id }
                      : { password, otp },
                  )
                }
              >
                {busy ? "Đang thực hiện…" : "Xác nhận"}
              </button>
            </>
          }
        >
          <p className={ui.description}>
            {confirmation.kind === "revoke"
              ? `Đăng xuất ${confirmation.label}?${confirmation.id === "all" || confirmation.id === current ? " Phiên hiện tại cũng sẽ kết thúc. Bạn cần đăng nhập lại để tiếp tục giao hàng." : " Thiết bị đó sẽ cần đăng nhập lại."}`
              : "Tài khoản sẽ không còn yêu cầu mã từ ứng dụng xác thực. Bạn cần đăng nhập lại sau khi thay đổi."}
          </p>
        </Modal>
      )}
    </div>
  );
  return signed ? (
    <ShipperShell
      title="Bảo mật tài khoản"
      description="Quản lý thiết bị và cách đăng nhập"
      icon="profile"
    >
      {content}
    </ShipperShell>
  ) : (
    <GuestFrame title="Bảo mật tài khoản">{content}</GuestFrame>
  );
}
