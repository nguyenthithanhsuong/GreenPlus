"use client";

import typography from "../../../frontend/shared/CustomerAccessTypography.module.css";
import { AuthOptions, OtpField } from "../../../../packages/support-ui/AuthOptions";
import { needsOtp, loginFeedback } from "../../../../packages/support-ui/auth-feedback.mjs";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useState } from "react";
import ConfirmActionDialog from "../../../frontend/shared/ConfirmActionDialog";
import { useAuthStore } from "@/lib/stores/authStore";
import { Eye, EyeOff, Leaf, QrCode, Sparkles } from "lucide-react";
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
    <main className={`${typography.auth} relative min-h-dvh overflow-hidden bg-[var(--gp-canvas)] text-[var(--gp-on-surface)]`}>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,_rgba(19,135,94,0.14),_transparent_42%),radial-gradient(circle_at_bottom_right,_rgba(16,185,129,0.10),_transparent_40%)]"
      />

      <div className="relative mx-auto flex min-h-dvh max-w-5xl items-center px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
        <div className="mx-auto grid w-full max-w-xl overflow-hidden rounded-[28px] border border-[var(--gp-outline)] bg-[var(--gp-surface)] shadow-[0_24px_70px_rgba(15,23,42,0.12)] lg:mx-0 lg:max-w-none lg:grid-cols-[1.02fr_0.98fr]">
          <section
            className="hidden flex-col justify-between p-10 text-white lg:flex"
            style={{ background: "var(--gp-accent-gradient)" }}
          >
            <div>
              <div className="flex items-center gap-3 text-xl font-bold tracking-tight">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/favicon.ico"
                  width={38}
                  height={38}
                  alt=""
                  className="size-[38px] rounded-xl bg-white p-0.5 shadow-sm"
                />
                <span>GreenPlus</span>
              </div>
              <h1 className="mt-7 max-w-md text-3xl font-bold leading-snug tracking-tight">
                {copy.panelHeadline}
              </h1>
              <p className="mt-3 max-w-md text-sm leading-6 text-emerald-50/90">
                {copy.panelText}
              </p>
            </div>

            <ul className="mt-10 space-y-4 border-t border-white/15 pt-7 text-sm">
              <li className="flex items-start gap-3">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-white/15 text-emerald-100">
                  <Leaf className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-semibold text-white">Thực phẩm tươi sạch mỗi ngày</p>
                  <p className="mt-0.5 text-xs leading-5 text-emerald-50/80">
                    Đặt rau củ, trái cây trực tiếp từ cửa hàng gần bạn.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-white/15 text-emerald-100">
                  <QrCode className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-semibold text-white">Truy xuất nguồn gốc minh bạch</p>
                  <p className="mt-0.5 text-xs leading-5 text-emerald-50/80">
                    Quét mã QR xem ngay nhà cung cấp, ngày thu hoạch và hạn dùng.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-white/15 text-emerald-100">
                  <Sparkles className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-semibold text-white">Cộng đồng Green Creator</p>
                  <p className="mt-0.5 text-xs leading-5 text-emerald-50/80">
                    Khám phá thực đơn và chia sẻ câu chuyện sống xanh.
                  </p>
                </div>
              </li>
            </ul>
          </section>

          <section className="p-6 sm:p-9 lg:p-10">
            <div className="mx-auto max-w-md">
              <div
                className="mb-6 flex items-center gap-3 rounded-2xl px-4 py-3 text-white lg:hidden"
                style={{ background: "var(--gp-accent-gradient)" }}
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/15 ring-1 ring-white/20">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/favicon.ico"
                    width={30}
                    height={30}
                    alt=""
                    className="size-[30px] rounded-md bg-white p-0.5"
                  />
                </span>
                <span className="min-w-0">
                  <span className="block text-[11px] font-bold uppercase tracking-[0.18em] text-emerald-100">
                    GreenPlus
                  </span>
                  <span className="mt-0.5 block text-sm font-semibold leading-5 text-white">
                    {copy.panelHeadline}
                  </span>
                </span>
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--gp-accent-text)]">
                  {copy.routeLabel}
                </p>
                <h2 className="mt-2 text-2xl font-bold tracking-tight text-[var(--gp-on-surface)] sm:text-[26px]">
                  {copy.title}
                </h2>
                <p className="mt-1.5 text-sm leading-6 text-[var(--gp-muted-text)]">
                  {copy.subtitle}
                </p>
              </div>

              <form className="mt-7 space-y-4" onSubmit={submit}>
                {!isLogin && (
                  <div>
                    <label
                      htmlFor="auth-name"
                      className="mb-1.5 block text-sm font-semibold text-[var(--gp-on-surface)]"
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
                      className="w-full rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] px-4 py-3 text-sm text-[var(--gp-on-surface)] placeholder:text-[var(--gp-muted-text)] focus:border-[var(--gp-accent-ring)] focus:bg-[var(--gp-surface)] focus:outline-none focus:ring-3 focus:ring-[var(--gp-accent-soft)]"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="mb-1.5 block text-sm font-semibold text-[var(--gp-on-surface)]"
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
                    autoComplete="email"
                    className="w-full rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] px-4 py-3 text-sm text-[var(--gp-on-surface)] placeholder:text-[var(--gp-muted-text)] focus:border-[var(--gp-accent-ring)] focus:bg-[var(--gp-surface)] focus:outline-none focus:ring-3 focus:ring-[var(--gp-accent-soft)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className="mb-1.5 block text-sm font-semibold text-[var(--gp-on-surface)]"
                  >
                    Mật khẩu
                  </label>
                  <div className="relative">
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
                      className="w-full rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] px-4 py-3 pr-12 text-sm text-[var(--gp-on-surface)] placeholder:text-[var(--gp-muted-text)] focus:border-[var(--gp-accent-ring)] focus:bg-[var(--gp-surface)] focus:outline-none focus:ring-3 focus:ring-[var(--gp-accent-soft)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-[var(--gp-muted-text)] hover:text-[var(--gp-on-surface)]"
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
                      className="mb-1.5 block text-sm font-semibold text-[var(--gp-on-surface)]"
                    >
                      Xác nhận mật khẩu
                    </label>
                    <div className="relative">
                      <input
                        id="auth-confirm-password"
                        type={showConfirmPassword ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Nhập lại mật khẩu"
                        autoComplete="new-password"
                        className="w-full rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] px-4 py-3 pr-12 text-sm text-[var(--gp-on-surface)] placeholder:text-[var(--gp-muted-text)] focus:border-[var(--gp-accent-ring)] focus:bg-[var(--gp-surface)] focus:outline-none focus:ring-3 focus:ring-[var(--gp-accent-soft)]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={
                          showConfirmPassword
                            ? "Ẩn mật khẩu xác nhận"
                            : "Hiện mật khẩu xác nhận"
                        }
                        className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-[var(--gp-muted-text)] hover:text-[var(--gp-on-surface)]"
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
                  className="w-full rounded-xl bg-[var(--gp-primary)] px-5 py-3.5 text-sm font-bold text-[var(--gp-on-primary)] transition hover:brightness-105 disabled:opacity-60"
                >
                  {loading ? "Vui lòng chờ..." : copy.submitLabel}
                </button>
              </form>

              {isLogin && <AuthOptions />}

              <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gp-outline)] pt-5">
                <p className="text-sm text-[var(--gp-muted-text)]">
                  {isLogin ? "Chưa có tài khoản?" : "Đã có tài khoản?"}
                </p>
                <Link
                  href={copy.toggleHref}
                  className="text-sm font-semibold text-[var(--gp-accent-text)] hover:underline"
                >
                  {copy.toggleLabel}
                </Link>
              </div>

              {error && (
                <p
                  role="alert"
                  className="mt-4 rounded-xl border border-[var(--gp-danger)] bg-[var(--gp-danger-soft)] px-4 py-3 text-sm font-medium text-[var(--gp-danger)]"
                >
                  {error}
                </p>
              )}

              {success && (
                <p
                  role="status"
                  className="mt-4 rounded-xl border border-[var(--gp-accent-ring)] bg-[var(--gp-accent-soft)] px-4 py-3 text-sm font-medium text-[var(--gp-accent-text)]"
                >
                  {success}
                </p>
              )}
            </div>
          </section>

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
        </div>
      </div>
    </main>
  );
}
