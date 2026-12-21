"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import {
  applyAppearance,
  colorSchemeSnapshot,
  preferenceSnapshot,
} from "../../../packages/support-ui/theme-preference";

export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    applyAppearance(preferenceSnapshot(), "emerald", colorSchemeSnapshot());
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="vi">
      <head>
        <style>{`html{--gp-error-canvas:#f3f8f4;--gp-error-ink:#183b2d;--gp-error-muted:#61776c;--gp-error-border:#d9e7df;--gp-error-surface:#fff;--gp-error-primary:#13875e;--gp-error-on-primary:#fff}html[data-gp-theme="dark"]{--gp-error-canvas:#0e1d16;--gp-error-ink:#edf6f0;--gp-error-muted:#b3c8bc;--gp-error-border:#304c3c;--gp-error-surface:#172c21;--gp-error-primary:#68d5a7;--gp-error-on-primary:#103324}button:focus-visible,a:focus-visible{outline:3px solid var(--gp-error-primary);outline-offset:3px}`}</style>
      </head>
      <body
        style={{
          margin: 0,
          background: "var(--gp-error-canvas)",
          color: "var(--gp-error-ink)",
          fontFamily: "system-ui,sans-serif",
        }}
      >
        <main
          style={{
            minHeight: "100dvh",
            display: "grid",
            placeItems: "center",
            padding: 20,
          }}
        >
          <section
            style={{
              width: "100%",
              maxWidth: 460,
              padding: 28,
              border: "1px solid var(--gp-error-border)",
              borderRadius: 22,
              background: "var(--gp-error-surface)",
            }}
          >
            <p style={{ fontSize: 18, fontWeight: 750, margin: 0 }}>
              GreenPlus Shipper
            </p>
            <h1
              style={{ fontSize: 22, lineHeight: 1.4, margin: "20px 0 10px" }}
            >
              Chưa tải được ứng dụng
            </h1>
            <p
              style={{
                fontSize: 14,
                lineHeight: 1.65,
                color: "var(--gp-error-muted)",
              }}
            >
              Hãy thử tải lại. Nếu vừa thực hiện một thao tác giao hàng, hãy
              kiểm tra kết quả trước khi xác nhận lần nữa.
            </p>
            <button
              type="button"
              onClick={() => retry()}
              style={{
                width: "100%",
                minHeight: 48,
                padding: 12,
                marginTop: 12,
                border: 0,
                borderRadius: 12,
                background: "var(--gp-error-primary)",
                color: "var(--gp-error-on-primary)",
                font: "700 14px system-ui",
                cursor: "pointer",
              }}
            >
              Thử tải lại
            </button>
            {/* Root error may replace the router; use a full navigation to recover. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/"
              style={{
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                minHeight: 44,
                marginTop: 8,
                color: "var(--gp-error-primary)",
                fontSize: 14,
                fontWeight: 600,
              }}
            >
              Về đơn giao
            </a>
          </section>
        </main>
      </body>
    </html>
  );
}
