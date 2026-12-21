"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

const labels = {
  "supabase-online": "Supabase Online",
  "docker-multitenant": "Canonical Docker Multi-tenancy",
};

type BackendStatus = {
  provider: keyof typeof labels;
  ready: boolean;
  checkedAt: string;
};

export default function StorageModeSetting() {
  const [status, setStatus] = useState<BackendStatus | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setStatus(null);
    setError("");
    try {
      const response = await fetch("/api/settings/storage-mode", {
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
      });
      const value = await response.json();
      if ((response.ok || response.status === 503)
        && Object.hasOwn(labels, value?.provider)
        && typeof value.ready === "boolean"
        && value.ready === response.ok
        && typeof value.checkedAt === "string"
        && Number.isFinite(Date.parse(value.checkedAt))) {
        if (!controller.signal.aborted) setStatus(value as BackendStatus);
      } else {
        throw new Error();
      }
    } catch {
      if (!controller.signal.aborted) setError("Không thể xác minh nguồn dữ liệu.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => pending.current?.abort();
  }, [refresh]);

  return (
    <section className="mt-6 space-y-3 rounded-2xl border border-gray-200 bg-white p-5">
      <div role="status" aria-live="polite">
        {busy && <p>Đang xác minh nguồn dữ liệu…</p>}
        {status && (
          <>
            <h2 className="font-semibold text-slate-900">{labels[status.provider]}</h2>
            <p className={status.ready ? "text-emerald-700" : "text-amber-700"}>
              {status.ready ? "Sẵn sàng" : "Không sẵn sàng"} ·{" "}
              <time dateTime={status.checkedAt}>{new Date(status.checkedAt).toLocaleString("vi-VN")}</time>
            </p>
          </>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-4 text-sm font-medium text-emerald-700">
        <button type="button" onClick={() => void refresh()} disabled={busy} className="underline disabled:opacity-50">
          Kiểm tra lại kết nối
        </button>
        <Link href="/settings/stores" className="underline">Quản lý cửa hàng</Link>
      </div>
    </section>
  );
}
