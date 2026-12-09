"use client";

import { useState } from "react";
import { useAuthStore } from "../../../src/lib/stores/authStore";
import typography from "./CustomerProfileUtilities.module.css";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import {
  SCREEN_BACKGROUND_GRADIENT,
  SCREEN_CONTENT_PADDING_X,
  SCREEN_MAX_WIDTH_PX,
  SCREEN_SIDE_PADDING_PX,
} from "../../shared/screen.styles";

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    background: SCREEN_BACKGROUND_GRADIENT,
    padding: `0 ${SCREEN_SIDE_PADDING_PX}`,
  },
  container: {
    width: "100%",
    maxWidth: SCREEN_MAX_WIDTH_PX,
    minHeight: "100vh",
    background: "var(--gp-canvas)",
    color: "var(--gp-on-surface)",
    margin: "0 auto",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    fontFamily: "var(--gp-font-sans)",
  },
  main: {
    flex: 1,
    width: "100%",
    maxWidth: "560px",
    marginInline: "auto",
    padding: `20px ${SCREEN_CONTENT_PADDING_X} 120px`,
  },
  card: {
    borderRadius: "var(--gp-radius-card)",
    border: "1px solid var(--gp-outline)",
    background: "var(--gp-surface)",
    padding: "20px",
    display: "flex",
    flexDirection: "column",
    gap: "14px",
  },
  subtitle: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-14)",
    lineHeight: "20px",
    color: "var(--gp-muted-text)",
  },
  input: {
    width: "100%",
    boxSizing: "border-box",
    minHeight: "46px",
    borderRadius: "var(--gp-radius-control)",
    border: "1px solid var(--gp-outline)",
    background: "var(--gp-surface-muted)",
    color: "var(--gp-on-surface)",
    padding: "10px 14px",
    fontSize: "var(--gp-customer-type-size-14)",
  },
  submitButton: {
    minHeight: "46px",
    padding: "10px 20px",
    borderRadius: "12px",
    border: "none",
    background: "var(--gp-primary)",
    color: "var(--gp-on-primary)",
    fontSize: "var(--gp-customer-type-size-14)",
    fontWeight: "var(--gp-customer-type-button-weight)",
    cursor: "pointer",
  },
};

export default function ProfileChangePassword() {
  const { user } = useAuthStore();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    updated?: boolean;
    error?: string;
  } | null>(null);

  const changePassword = async () => {
    if (!user?.user_id) {
      setError("Vui lòng đăng nhập trước.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Mật khẩu mới và mật khẩu xác nhận không khớp.");
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await fetch("/api/account/change-password", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.user_id,
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });

      const data = (await response.json()) as {
        updated?: boolean;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error ?? "Không thể đổi mật khẩu.");
      }

      setResult(data);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (requestError) {
      setResult(null);
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Đã xảy ra lỗi không mong muốn.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={typography.page} style={styles.page}>
      <div style={styles.container}>
        <StorefrontPageHeader
          title="Đổi mật khẩu"
          backHref="/profile"
          backLabel="Quay lại hồ sơ"
        />

        <main style={styles.main}>
          <section style={styles.card}>
            <p style={styles.subtitle}>
              Đổi mật khẩu định kỳ để giữ an toàn cho tài khoản của bạn.
            </p>

            <input
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              placeholder="Mật khẩu hiện tại"
              type="password"
              autoComplete="current-password"
              style={styles.input}
            />

            <input
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="Mật khẩu mới"
              type="password"
              autoComplete="new-password"
              style={styles.input}
            />

            <input
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Xác nhận mật khẩu mới"
              type="password"
              autoComplete="new-password"
              style={styles.input}
            />

            {error && (
              <p role="alert" style={{ margin: 0, fontSize: "var(--gp-customer-type-size-13)", fontWeight: "var(--gp-customer-type-weight-600)", color: "var(--gp-danger)" }}>
                {error}
              </p>
            )}
            {result?.updated && (
              <p role="status" style={{ margin: 0, fontSize: "var(--gp-customer-type-size-13)", fontWeight: "var(--gp-customer-type-weight-600)", color: "var(--gp-success)" }}>
                Mật khẩu đã được thay đổi thành công!
              </p>
            )}

            <div>
              <button
                type="button"
                onClick={() => void changePassword()}
                disabled={
                  loading ||
                  !currentPassword ||
                  !newPassword ||
                  !confirmPassword
                }
                style={{
                  ...styles.submitButton,
                  opacity:
                    loading ||
                    !currentPassword ||
                    !newPassword ||
                    !confirmPassword
                      ? 0.55
                      : 1,
                }}
              >
                {loading ? "Đang cập nhật..." : "Đổi mật khẩu"}
              </button>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
