"use client";

import Link from "next/link";
import { AlertCircle, Check, CheckCircle2, ChevronRight, X } from "lucide-react";
import { useCartUiStore } from "@/lib/stores/cartUiStore";
import styles from "./CartToastHost.module.css";

export default function CartToastHost() {
  const toast = useCartUiStore((state) => state.toast);
  const dismissToast = useCartUiStore((state) => state.dismissToast);

  if (!toast) return null;

  const isError = toast.tone === "error";

  return (
    <div
      className={styles.host}
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
    >
      <div
        key={toast.id}
        className={`${styles.card}${isError ? ` ${styles.cardError}` : ""}`}
      >
        <div
          className={`${styles.media}${isError ? ` ${styles.mediaError}` : ""}`}
          aria-hidden="true"
        >
          {!isError && toast.imageUrl ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={toast.imageUrl} alt="" />
              <span className={styles.mediaCheckBadge}>
                <Check size={10} strokeWidth={3} />
              </span>
            </>
          ) : isError ? (
            <AlertCircle size={20} />
          ) : (
            <CheckCircle2 size={20} />
          )}
        </div>

        <div className={styles.body}>
          <p
            className={`${styles.title}${isError ? ` ${styles.titleError}` : ""}`}
          >
            {toast.title}
          </p>
          {toast.description ? (
            <p className={styles.description}>{toast.description}</p>
          ) : null}
        </div>

        <div className={styles.actions}>
          {toast.actionLabel && toast.actionHref ? (
            <Link
              href={toast.actionHref}
              className={styles.actionLink}
              onClick={dismissToast}
            >
              <span>{toast.actionLabel}</span>
              <ChevronRight size={13} aria-hidden="true" />
            </Link>
          ) : null}
          <button
            type="button"
            className={styles.closeBtn}
            onClick={dismissToast}
            aria-label="Đóng thông báo"
          >
            <X size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
