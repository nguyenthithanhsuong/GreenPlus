"use client";

import type React from "react";

type ConfirmationDialogProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmTone?: "danger" | "primary";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

const styles: Record<string, React.CSSProperties> = {
  backdrop: {
    position: "fixed",
    inset: 0,
    background: "rgba(15, 23, 42, 0.48)",
    backdropFilter: "blur(4px)",
    zIndex: 70,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "24px",
  },
  panel: {
    width: "100%",
    maxWidth: "360px",
    borderRadius: "20px",
    background: "var(--gp-surface, #FFFFFF)",
    border: "1px solid var(--gp-outline, #E5E7EB)",
    boxShadow: "0px 24px 48px rgba(15, 23, 42, 0.24)",
    padding: "20px",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  title: {
    margin: 0,
    color: "var(--gp-on-surface, #111827)",
    fontSize: "var(--gp-customer-type-size-16)",
    lineHeight: "24px",
    fontWeight: "var(--gp-customer-type-weight-700)",
  },
  message: {
    margin: 0,
    color: "var(--gp-muted-text, #4B5563)",
    fontSize: "var(--gp-customer-type-size-13)",
    lineHeight: "20px",
  },
  actions: {
    marginTop: "4px",
    display: "flex",
    gap: "10px",
  },
  buttonBase: {
    flex: 1,
    height: "42px",
    borderRadius: "12px",
    border: "1px solid var(--gp-outline, #D1D5DB)",
    background: "var(--gp-surface-muted, #FFFFFF)",
    color: "var(--gp-on-surface, #374151)",
    fontSize: "var(--gp-customer-type-size-14)",
    lineHeight: "20px",
    fontWeight: "var(--gp-customer-type-weight-700)",
    cursor: "pointer",
  },
  confirmPrimary: {
    border: "1px solid var(--gp-accent, #087d49)",
    background: "var(--gp-accent, #087d49)",
    color: "#FFFFFF",
    boxShadow: "0px 6px 14px -4px rgba(8, 125, 73, 0.45)",
  },
  confirmDanger: {
    border: "1px solid #DC2626",
    background: "#DC2626",
    color: "#FFFFFF",
    boxShadow: "0px 6px 14px -4px rgba(220, 38, 38, 0.45)",
  },
};

export default function ConfirmationDialog({
  open,
  title,
  message,
  confirmLabel = "Xác nhận",
  cancelLabel = "Đóng",
  confirmTone = "primary",
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmationDialogProps) {
  if (!open) {
    return null;
  }

  return (
    <div
      className="gp-animate-backdrop"
      style={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="gp-animate-modal" style={styles.panel}>
        <h3 style={styles.title}>{title}</h3>
        <p style={styles.message}>{message}</p>

        <div style={styles.actions}>
          <button
            type="button"
            style={styles.buttonBase}
            onClick={onCancel}
            disabled={busy}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            style={{
              ...styles.buttonBase,
              ...(confirmTone === "danger"
                ? styles.confirmDanger
                : styles.confirmPrimary),
            }}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Đang xử lý..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
