"use client";

import React from "react";
import { CalendarClock } from "lucide-react";

type PurchaseMode = "cart" | "subscription" | "group";

type PurchaseModeSelectorProps = {
  currentMode: PurchaseMode;
  onModeChange: (mode: PurchaseMode) => void;
};

const styles: Record<string, React.CSSProperties> = {
  toggleCard: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    width: "100%",
    padding: "12px 14px",
    borderRadius: "14px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "var(--gp-outline)",
    background: "var(--gp-surface-muted)",
    textAlign: "left",
    cursor: "pointer",
    transition:
      "background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease",
  },
  toggleCardActive: {
    background: "var(--gp-accent-soft)",
    borderColor: "var(--gp-accent-ring)",
  },
  left: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    minWidth: 0,
  },
  iconBox: {
    width: "34px",
    height: "34px",
    borderRadius: "10px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    background: "var(--gp-surface)",
    color: "var(--gp-accent-text)",
  },
  copy: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    minWidth: 0,
  },
  title: {
    fontSize: "var(--gp-customer-type-size-13-5)",
    fontWeight: "var(--gp-customer-type-weight-600)",
    lineHeight: 1.25,
    color: "var(--gp-on-surface)",
  },
  titleActive: {
    color: "var(--gp-accent-text)",
  },
  subtitle: {
    fontSize: "var(--gp-customer-type-size-12)",
    fontWeight: "var(--gp-customer-type-weight-500)",
    lineHeight: 1.35,
    color: "var(--gp-muted-text)",
  },
  switchTrack: {
    position: "relative",
    width: "44px",
    height: "24px",
    borderRadius: "999px",
    background: "var(--gp-outline)",
    flexShrink: 0,
    transition: "background-color 0.18s ease",
  },
  switchTrackActive: {
    background: "var(--gp-primary)",
  },
  switchThumb: {
    position: "absolute",
    top: "3px",
    left: "3px",
    width: "18px",
    height: "18px",
    borderRadius: "999px",
    background: "#ffffff",
    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.2)",
    transition: "transform 0.18s cubic-bezier(0.22, 1, 0.36, 1)",
  },
  switchThumbActive: {
    transform: "translateX(20px)",
  },
};

export default function PurchaseModeSelector({
  currentMode,
  onModeChange,
}: PurchaseModeSelectorProps) {
  const isSubscription = currentMode === "subscription";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isSubscription}
      aria-label="Đặt giao định kỳ sản phẩm này"
      onClick={() => onModeChange(isSubscription ? "cart" : "subscription")}
      style={{
        ...styles.toggleCard,
        ...(isSubscription ? styles.toggleCardActive : {}),
      }}
    >
      <span style={styles.left}>
        <span style={styles.iconBox} aria-hidden="true">
          <CalendarClock size={17} strokeWidth={2.1} />
        </span>
        <span style={styles.copy}>
          <span
            style={{
              ...styles.title,
              ...(isSubscription ? styles.titleActive : {}),
            }}
          >
            Đặt giao định kỳ sản phẩm này
          </span>
          <span style={styles.subtitle}>
            {isSubscription
              ? "Đang chọn giao định kỳ · Bấm nút bên dưới để chọn lịch"
              : "Tự động giao hàng tuần, 2 tuần hoặc hàng tháng"}
          </span>
        </span>
      </span>

      <span
        style={{
          ...styles.switchTrack,
          ...(isSubscription ? styles.switchTrackActive : {}),
        }}
        aria-hidden="true"
      >
        <span
          style={{
            ...styles.switchThumb,
            ...(isSubscription ? styles.switchThumbActive : {}),
          }}
        />
      </span>
    </button>
  );
}
