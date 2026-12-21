"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import NavigationBar from "../../../../frontend/dashboard/components/NavigationBar";
import { useAuthStore } from "@/lib/stores/authStore";
import { signOutCustomerSession } from "@/lib/sign-out-customer";
import { getSupabaseClient } from "@/lib/supabaseClient";
import ConfirmActionDialog from "../../../../frontend/shared/ConfirmActionDialog";
import typography from "../../../../frontend/profile/components/CustomerProfileUtilities.module.css";
import StorefrontPageHeader from "../../../../frontend/shared/components/StorefrontPageHeader";
import {
  SCREEN_BACKGROUND_GRADIENT,
  SCREEN_CONTENT_PADDING_X,
  SCREEN_MAX_WIDTH_PX,
  SCREEN_SIDE_PADDING_PX,
} from "../../../../frontend/shared/screen.styles";

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100dvh",
    background: SCREEN_BACKGROUND_GRADIENT,
    padding: `0 ${SCREEN_SIDE_PADDING_PX}`,
  },
  container: {
    width: "100%",
    maxWidth: SCREEN_MAX_WIDTH_PX,
    minHeight: "100dvh",
    background: "var(--gp-canvas)",
    color: "var(--gp-on-surface)",
    margin: "0 auto",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    fontFamily: "var(--gp-font-sans)",
  },
  mainContent: {
    flex: 1,
    width: "100%",
    maxWidth: "600px",
    marginInline: "auto",
    padding: `24px ${SCREEN_CONTENT_PADDING_X} 120px`,
    boxSizing: "border-box",
  },
  card: {
    width: "100%",
    borderRadius: "var(--gp-radius-card)",
    border: "1px solid var(--gp-outline)",
    background: "var(--gp-surface)",
    padding: "24px",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
  },
  badge: {
    display: "inline-flex",
    alignSelf: "flex-start",
    borderRadius: "999px",
    background: "rgba(245, 158, 11, 0.16)",
    color: "#d97706",
    padding: "5px 12px",
    fontSize: "var(--gp-customer-type-size-12)",
    fontWeight: "var(--gp-customer-type-label-weight)",
  },
  headline: {
    margin: 0,
    fontSize: "var(--gp-customer-type-lock-headline-size)",
    lineHeight: "28px",
    fontWeight: "var(--gp-customer-type-heading-weight)",
    color: "var(--gp-on-surface)",
  },
  description: {
    margin: 0,
    color: "var(--gp-muted-text)",
    fontSize: "var(--gp-customer-type-size-14)",
    lineHeight: "22px",
  },
  userBox: {
    borderRadius: "14px",
    background: "var(--gp-surface-muted)",
    border: "1px solid var(--gp-outline)",
    padding: "16px",
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  },
  userLabel: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-11-5)",
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: "var(--gp-accent-text, var(--gp-primary))",
    fontWeight: "var(--gp-customer-type-label-weight)",
  },
  userValue: {
    margin: 0,
    fontSize: "var(--gp-customer-type-lock-user-name-size)",
    fontWeight: "var(--gp-customer-type-label-weight)",
    color: "var(--gp-on-surface)",
  },
  buttonRow: {
    display: "flex",
    gap: "12px",
    flexWrap: "wrap",
    paddingTop: "8px",
  },
  primaryButton: {
    border: "none",
    borderRadius: "12px",
    minHeight: "44px",
    padding: "0 18px",
    fontSize: "var(--gp-customer-type-size-14)",
    fontWeight: "var(--gp-customer-type-button-weight)",
    cursor: "pointer",
    background: "var(--gp-danger, #dc2626)",
    color: "#FFFFFF",
  },
  secondaryButton: {
    border: "1px solid var(--gp-outline)",
    borderRadius: "12px",
    minHeight: "44px",
    padding: "0 18px",
    fontSize: "var(--gp-customer-type-size-14)",
    fontWeight: "var(--gp-customer-type-weight-600)",
    cursor: "pointer",
    background: "var(--gp-surface-muted)",
    color: "var(--gp-on-surface)",
  },
  infoText: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-13-5)",
    color: "var(--gp-muted-text)",
  },
  errorText: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-13-5)",
    fontWeight: "var(--gp-customer-type-weight-600)",
    color: "var(--gp-danger, #dc2626)",
  },
};

export default function LockAccountPage() {
  const router = useRouter();
  const initialized = useAuthStore((state) => state.initialized);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const [processing, setProcessing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    if (!initialized) {
      return;
    }

    if (!isAuthenticated || !user?.user_id) {
      router.replace("/login");
    }
  }, [initialized, isAuthenticated, router, user?.user_id]);

  const handleLogout = async () => {
    if (processing) {
      return;
    }

    setProcessing(true);
    setError(null);
    setMessage(null);

    try {
      await signOutCustomerSession();
      const supabase = getSupabaseClient();
      await supabase.auth.signOut().catch(() => undefined);
      clearAuth();
      router.replace("/login");
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Đăng xuất thất bại.");
    } finally {
      setProcessing(false);
    }
  };

  const handleLockAndLogout = async () => {
    if (processing || !user?.user_id) {
      return;
    }
    setProcessing(true);
    setError(null);
    setMessage(null);

    try {
      const response = await fetch("/api/account/status", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userId: user.user_id,
          status: "inactive",
        }),
      });

      const data = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!response.ok) {
        throw new Error(data?.error ?? "Không thể khóa tài khoản.");
      }

      await signOutCustomerSession();
      const supabase = getSupabaseClient();
      await supabase.auth.signOut().catch(() => undefined);
      clearAuth();
      setMessage("Tài khoản đã được khóa và bạn đã được đăng xuất.");
      router.replace("/login");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể khóa tài khoản.",
      );
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className={typography.page} style={styles.page}>
      <div style={styles.container}>
        <StorefrontPageHeader
          title="Khóa tài khoản"
          description="Tạm ngưng hoạt động tài khoản của bạn."
          onBack={() => router.back()}
          backLabel="Quay lại"
        />

        <main style={styles.mainContent}>
          <section style={styles.card}>
            <span style={styles.badge}>Cảnh báo</span>
            <h2 style={styles.headline}>
              Đưa tài khoản về trạng thái không hoạt động
            </h2>
            <p style={styles.description}>
              Khi khóa tài khoản, bạn sẽ bị đăng xuất ngay và lần đăng nhập sau
              sẽ cần mở khóa lại.
            </p>

            <div style={styles.userBox}>
              <p style={styles.userLabel}>Tài khoản hiện tại</p>
              <p style={styles.userValue}>{user?.name ?? "Người dùng"}</p>
              <p style={styles.infoText}>{user?.email ?? "Chưa có email"}</p>
              <p style={styles.infoText}>
                Trạng thái hiện tại:{" "}
                {user?.status === "active"
                  ? "Đang hoạt động"
                  : user?.status === "inactive"
                    ? "Tạm khóa"
                    : "Đang cập nhật"}
              </p>
            </div>

            {message ? <p style={styles.infoText}>{message}</p> : null}
            {error ? <p style={styles.errorText}>{error}</p> : null}

            <div style={styles.buttonRow}>
              <button
                type="button"
                style={styles.primaryButton}
                onClick={() => setConfirmOpen(true)}
                disabled={processing}
              >
                {processing ? "Đang xử lý..." : "Khóa tài khoản và đăng xuất"}
              </button>
              <button
                type="button"
                style={styles.secondaryButton}
                onClick={() => void handleLogout()}
                disabled={processing}
              >
                Chỉ đăng xuất
              </button>
            </div>
          </section>
        </main>

        <NavigationBar />

        <ConfirmActionDialog
          open={confirmOpen}
          title="Xác nhận khóa tài khoản"
          message="Bạn chắc chắn muốn tạm khóa tài khoản này và đăng xuất ngay bây giờ?"
          confirmLabel="Khóa và đăng xuất"
          confirmVariant="danger"
          loading={processing}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={async () => {
            setConfirmOpen(false);
            await handleLockAndLogout();
          }}
        />
      </div>
    </div>
  );
}
