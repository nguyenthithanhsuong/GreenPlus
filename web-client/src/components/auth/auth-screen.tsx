"use client";

import styles from "./auth-screen.module.css";
import typography from "../../../frontend/shared/CustomerAccessTypography.module.css";
import { AuthOptions, OtpField } from "../../../../packages/support-ui/AuthOptions";
import { needsOtp, loginFeedback } from "../../../../packages/support-ui/auth-feedback.mjs";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useState } from "react";
import ConfirmActionDialog from "../../../frontend/shared/ConfirmActionDialog";
import { useAuthStore } from "@/lib/stores/authStore";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Leaf, QrCode, ShoppingBag, Sparkles, Store } from "lucide-react";
import { logger } from "@/lib/logger";

type AuthMode = "login" | "register";

type AuthScreenProps = {
  mode: AuthMode;
};

function getAuthCopy(mode: AuthMode) {
  return mode === "login"
    ? {
        title: "Đăng nhập",
        subtitle:
          "Chào mừng bạn quay lại. Đăng nhập để tiếp tục vào GreenPlus.",
        submitLabel: "Đăng nhập",
        toggleLabel: "Tạo tài khoản",
        toggleHref: "/register",
        routeLabel: "Đăng nhập khách hàng",
        panelHeadline: "Tiếp tục mua sắm cùng GreenPlus",
        panelText:
          "Đăng nhập để tiếp tục mua sắm và theo dõi đơn hàng của bạn.",
      }
    : {
        title: "Đăng ký",
        subtitle:
          "Tạo tài khoản để bắt đầu mua sắm và theo dõi đơn hàng của bạn.",
        submitLabel: "Đăng ký",
        toggleLabel: "Quay lại đăng nhập",
        toggleHref: "/login",
        routeLabel: "Đăng ký khách hàng",
        panelHeadline: "Bắt đầu cùng GreenPlus",
        panelText:
          "Tạo tài khoản để mua sắm và theo dõi đơn hàng của bạn.",
      };
}

export function AuthScreen({ mode }: AuthScreenProps) {
  const isLogin = mode === "login";
  const copy = getAuthCopy(mode);
  const router = useRouter();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const initialized = useAuthStore((state) => state.initialized);
  const setAuth = useAuthStore((state) => state.setAuth);
  const clearAuth = useAuthStore((state) => state.clearAuth);

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [otpRequired, setOtpRequired] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [unlockDialogOpen, setUnlockDialogOpen] = useState(false);
  const [bannedDialogOpen, setBannedDialogOpen] = useState(false);

  useEffect(() => {
    if (!initialized || !isAuthenticated || !isLogin) return;
    let active = true;
    void fetch("/api/auth/customer-session", { cache: "no-store", credentials: "same-origin" })
      .then(async response => {
        if (!active) return;
        if (response.ok) { router.replace("/dashboard"); return; }
        if (response.status === 401 || response.status === 403) clearAuth();
        // A temporary server/database error must not cause a login redirect loop.
      }).catch(() => {});
    return () => { active = false; };
  }, [initialized, isAuthenticated, isLogin, router, clearAuth]);

  const applyLoginResponse = (data: unknown) => {
    if (typeof data !== "object" || data === null) {
      throw new Error("Phản hồi đăng nhập không hợp lệ.");
    }

    const payload = data as {
      session?: {
        session_id?: string;
        user_id?: string;
        login_time?: string;
        access_token?: string;
      } | null;
      user?: {
        user_id?: string;
        name?: string;
        email?: string;
        phone?: string | null;
        address?: string | null;
        image_url?: string | null;
        status?: string;
      } | null;
    };

    const sessionId = payload.session?.session_id?.trim() ?? "";
    const userId =
      payload.session?.user_id?.trim() ?? payload.user?.user_id?.trim() ?? "";

    if (!sessionId || !userId || !payload.user) {
      throw new Error("Phản hồi đăng nhập không hợp lệ.");
    }

    setAuth({
      session: {
        session_id: sessionId,
        user_id: userId,
        login_time: payload.session?.login_time ?? new Date().toISOString(),
      },
      user: {
        user_id: payload.user.user_id ?? userId,
        name: payload.user.name ?? "",
        email: payload.user.email ?? "",
        phone: payload.user.phone ?? null,
        address: payload.user.address ?? null,
        image_url: payload.user.image_url ?? null,
        status: payload.user.status ?? "active",
      },
      token: payload.session?.access_token ?? sessionId,
    });

    router.replace("/dashboard");
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      if (isLogin) {
        logger.info("Login attempt", { email });
        const start = Date.now();

        const signInResponse = await fetch("/api/auth/sign-in", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password, otp }),
        });

        const signInData = (await signInResponse
          .json()
          .catch(() => null)) as unknown;
        const duration_ms = Date.now() - start;

        if (!signInResponse.ok) {
          const message =
            typeof signInData === "object" &&
            signInData !== null &&
            "error" in signInData
              ? String((signInData as { error: string }).error)
              : "Không thể đăng nhập.";

          if (needsOtp(signInResponse.status, message)) setOtpRequired(true);
          if (
            typeof signInData === "object" &&
            signInData !== null &&
            "status" in signInData
          ) {
            const status = (signInData as { status?: string }).status;
            if (status === "banned") {
              logger.warn("Login blocked: account banned", { email });
              setBannedDialogOpen(true);
              return;
            } else if (status === "inactive" || status === "suspended") {
              logger.warn("Login blocked: account inactive/suspended", {
                email,
                status,
              });
              setUnlockDialogOpen(true);
              return;
            }
          }

          if (message.includes("banned")) {
            logger.warn("Login blocked: banned (message)", { email });
            setBannedDialogOpen(true);
            return;
          }

          if (message.includes("account is not active")) {
            logger.warn("Login blocked: account not active (message)", {
              email,
            });
            setUnlockDialogOpen(true);
            return;
          }

          logger.error("Login failed", {
            email,
            message,
            status: signInResponse.status,
            duration_ms,
          });
          throw new Error(loginFeedback(signInResponse.status, message));
        }

        logger.info("Login success", { email, duration_ms });
        setSuccess("Đăng nhập thành công.");
        applyLoginResponse(signInData);
        return;
      }

      logger.info("Register attempt", { email, name });
      const start = Date.now();

      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password, confirmPassword }),
      });

      const data = (await response.json().catch(() => null)) as unknown;
      const duration_ms = Date.now() - start;

      if (!response.ok) {
        const message =
          typeof data === "object" && data !== null && "error" in data
            ? String((data as { error: string }).error)
            : "Không thể đăng ký.";
        logger.error("Register failed", {
          email,
          message,
          status: response.status,
          duration_ms,
        });
        throw new Error(message);
      }

      logger.info("Register success", { email, duration_ms });
      setSuccess("Tài khoản đã được tạo thành công.");
    } catch (submitError) {
      if (!(
        submitError instanceof Error &&
        submitError.message !== "Đã xảy ra lỗi không mong muốn."
      )) {
        logger.error("Unexpected auth error", {
          error:
            submitError instanceof Error
              ? submitError.message
              : String(submitError),
          mode,
          email,
        });
      }
      setSuccess(null);
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Đã xảy ra lỗi không mong muốn.",
      );
    } finally {
      setLoading(false);
    }
  };

  async function handleConfirmUnlock() {
    setUnlockDialogOpen(false);
    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      logger.info("Unlock attempt", { email });

      const unlockResponse = await fetch("/api/auth/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const unlockData = (await unlockResponse
        .json()
        .catch(() => null)) as unknown;
      if (!unlockResponse.ok) {
        const unlockMessage =
          typeof unlockData === "object" &&
          unlockData !== null &&
          "error" in unlockData
            ? String((unlockData as { error: string }).error)
            : "Không thể mở khóa tài khoản.";
        logger.error("Unlock failed", {
          email,
          message: unlockMessage,
          status: unlockResponse.status,
        });
        throw new Error(unlockMessage);
      }

      logger.info("Unlock success, retrying login", { email });

      const retryResponse = await fetch("/api/auth/sign-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const retryData = (await retryResponse
        .json()
        .catch(() => null)) as unknown;
      if (!retryResponse.ok) {
        const retryMessage =
          typeof retryData === "object" &&
          retryData !== null &&
          "error" in retryData
            ? String((retryData as { error: string }).error)
            : "Không thể đăng nhập.";
        logger.error("Login after unlock failed", {
          email,
          message: retryMessage,
        });
        throw new Error(retryMessage);
      }

      logger.info("Login after unlock success", { email });
      setSuccess("Tài khoản đã được mở khóa và đăng nhập thành công.");
      applyLoginResponse(retryData);
    } catch (e) {
      logger.error("Unlock flow error", {
        error: e instanceof Error ? e.message : String(e),
        email,
      });
      setError(
        e instanceof Error ? e.message : "Đã xảy ra lỗi không mong muốn.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className={`${typography.auth} ${styles.page}`}>
      <div className={styles.surface}>
        <header className={styles.header}>
          <Link href="/dashboard" className={styles.brand} aria-label="GreenPlus - Trang chủ">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/greenplus.ico" width={34} height={34} alt="" />
            <span>GreenPlus<small>TƯƠI XANH MỖI NGÀY</small></span>
          </Link>
          <Link href="/dashboard" className={styles.headerLink}><ArrowLeft size={16} aria-hidden="true" /> Khám phá</Link>
        </header>
        <div className={styles.content}>
          <section className={styles.welcome} aria-label="Mua sắm cùng GreenPlus">
            <p className={styles.eyebrow}><Leaf size={15} aria-hidden="true" /> Mỗi ngày, một lựa chọn xanh</p>
            <h1 className={styles.title}>Ăn lành.<br />Sống xanh.</h1>
            <p className={styles.subtitle}>Tươi ngon từ cửa hàng đến bữa ăn của bạn. Bắt đầu những điều tốt lành cùng GreenPlus.</p>
            <div className={styles.illustration} aria-hidden="true">
              <span className={styles.orbit} />
              <span className={styles.visualLeaf}><Leaf size={65} strokeWidth={1.3} /></span>
              <div className={styles.bag}><ShoppingBag size={96} strokeWidth={1.1} /><span>green choices</span></div>
              <span className={styles.visualTag}><Store size={17} /> Từ cửa hàng bạn chọn</span>
              <span className={styles.visualNote}><Sparkles size={17} /> Cho bữa ăn mỗi ngày</span>
            </div>
            <div className={styles.benefits}>
              <span><QrCode size={18} aria-hidden="true" /> Khám phá nguồn gốc</span>
              <span><ShoppingBag size={18} aria-hidden="true" /> Theo dõi đơn dễ dàng</span>
            </div>
          </section>
          <section className={styles.card} aria-labelledby="customer-auth-title">
            <div className={styles.cardHeader}>
              <p className={styles.kicker}>TÀI KHOẢN GREENPLUS</p>
              <h2 id="customer-auth-title" className={styles.cardTitle}>{isLogin ? "Chào mừng trở lại" : "Bắt đầu hành trình xanh"}</h2>
              <p className={styles.cardDescription}>{isLogin ? "Đăng nhập để tiếp tục mua sắm cùng GreenPlus." : "Tạo tài khoản để mua sắm và theo dõi đơn hàng."}</p>
            </div>
            {error && <p role="alert" className={styles.alert}>{error}</p>}
            {success && <p role="status" className={styles.success}>{success}</p>}
              <form className={styles.form} onSubmit={submit}>
                {!isLogin && (
                  <div>
                    <label
                      htmlFor="auth-name"
                      className={styles.label}
                    >
                      Họ và tên
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Nhập họ và tên"
                      autoComplete="name"
                      className={styles.input}
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className={styles.label}
                  >
                    Email
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setOtpRequired(false);
                      setOtp("");
                    }}
                    placeholder="name@example.com"
                    autoComplete={isLogin ? "username" : "email"}
                    autoCapitalize="none"
                    spellCheck={false}
                    className={styles.input}
                  />
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className={styles.label}
                  >
                    Mật khẩu
                  </label>
                  <div className={styles.passwordField}>
                    <input
                      id="auth-password"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setOtpRequired(false);
                        setOtp("");
                      }}
                      placeholder="Nhập mật khẩu"
                      autoComplete={isLogin ? "current-password" : "new-password"}
                      className={`${styles.input} ${styles.passwordInput}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      className={styles.visibilityButton}
                    >
                      {showPassword ? (
                        <EyeOff className="h-5 w-5" aria-hidden="true" />
                      ) : (
                        <Eye className="h-5 w-5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {!isLogin && (
                  <div>
                    <label
                      htmlFor="auth-confirm-password"
                      className={styles.label}
                    >
                      Xác nhận mật khẩu
                    </label>
                    <div className={styles.passwordField}>
                      <input
                        id="auth-confirm-password"
                        type={showConfirmPassword ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Nhập lại mật khẩu"
                        autoComplete="new-password"
                        className={`${styles.input} ${styles.passwordInput}`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={
                          showConfirmPassword
                            ? "Ẩn mật khẩu xác nhận"
                            : "Hiện mật khẩu xác nhận"
                        }
                        className={styles.visibilityButton}
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="h-5 w-5" aria-hidden="true" />
                        ) : (
                          <Eye className="h-5 w-5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {isLogin && otpRequired && <OtpField value={otp} onChange={setOtp} />}

                <button
                  type="submit"
                  disabled={loading}
                  className={styles.submit}
                >
                  <span>{loading ? "Vui lòng chờ..." : copy.submitLabel}</span>
                  {!loading && <ArrowRight size={18} aria-hidden="true" />}
                </button>
              </form>
            {isLogin && <div className={styles.authExtras}><AuthOptions /></div>}
            <div className={styles.switchMode}>
              <span>{isLogin ? "Chưa có tài khoản?" : "Đã có tài khoản?"}</span>
              <Link href={copy.toggleHref}>{copy.toggleLabel}<ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
          </section>
        </div>
        <p className={styles.footer}>GreenPlus · Tươi ngon mỗi ngày, sống xanh mỗi bước.</p>
      </div>
          <ConfirmActionDialog
            open={unlockDialogOpen}
            title="Tài khoản bị khóa"
            message="Tài khoản đang bị khóa. Mở khóa và đăng nhập lại?"
            confirmLabel="Mở khóa và đăng nhập"
            confirmVariant="warning"
            loading={loading}
            onCancel={() => setUnlockDialogOpen(false)}
            onConfirm={() => void handleConfirmUnlock()}
          />
          <ConfirmActionDialog
            open={bannedDialogOpen}
            title="Tài khoản bị cấm"
            message="Tài khoản của bạn đã bị cấm và không thể đăng nhập. Vui lòng liên hệ với bộ phận hỗ trợ để biết thêm thông tin."
            confirmLabel="Đóng"
            confirmVariant="danger"
            loading={false}
            onCancel={() => setBannedDialogOpen(false)}
            onConfirm={() => setBannedDialogOpen(false)}
          />

    </main>
  );
}
