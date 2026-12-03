"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuthStore } from "../../src/lib/stores/authStore";
import { asPortalRole } from "@/lib/portal-access";

type Mode = "supabase" | "docker";
type ModeResponse = {
  mode: Mode;
  coreBackend?: "local" | "configured";
  dockerConfigured: boolean;
  dockerReady: boolean;
  dockerLocation?: "local" | "internal" | "remote" | null;
  dockerError?: string | null;
  error?: string;
};

export default function StorageModeSetting() {
  const role = asPortalRole(useAuthStore((s) => s.user?.role_name ?? s.session?.role_name));
  const [mode, setMode] = useState<Mode>("supabase");
  const [coreBackend,setCoreBackend]=useState<"local"|"configured"|null>(null);
  const [checkedAt,setCheckedAt]=useState("");
  const [configured, setConfigured] = useState(false);
  const [ready, setReady] = useState(false);
  const [location, setLocation] = useState<"local" | "internal" | "remote" | null>(null);
  const [diagnostic, setDiagnostic] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const refresh = useCallback(async (signal?: AbortSignal) => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/settings/storage-mode", { cache: "no-store", signal: signal ?? AbortSignal.timeout(15000) });
      const value = (await res.json()) as ModeResponse;
      if (!res.ok) throw new Error(value.error || "Cannot read mode");
      if (signal?.aborted) return;
      setMode(value.mode);
      setCoreBackend(value.coreBackend ?? "configured");
      setCheckedAt(new Date().toLocaleTimeString("vi-VN"));
      setConfigured(Boolean(value.dockerConfigured));
      setReady(Boolean(value.dockerReady));
      setLocation(value.dockerLocation ?? null);
      setDiagnostic(value.dockerError ?? "");
    } catch (cause) {
      if (!signal?.aborted) { setReady(false); setCheckedAt(new Date().toLocaleTimeString("vi-VN")); setError(cause instanceof Error ? cause.message : "Cannot read mode"); }
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, []);
  useEffect(() => {
    if (role !== "admin") return;
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [role, refresh]);
  if (role !== "admin") return null;
  async function toggle() {
    const next: Mode = mode === "supabase" ? "docker" : "supabase";
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/settings/storage-mode", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: next }),
      });
      const value = (await res.json()) as ModeResponse;
      if (!res.ok) throw new Error(value.error || "Cannot change mode");
      setMode(value.mode);
      if (next === "docker") setReady(true);
      // Pages use a server-side HttpOnly cookie; refresh to avoid stale Supabase state.
      window.location.reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Cannot change mode"); }
    finally { setBusy(false); }
  }
  return <section className="mt-6 rounded-2xl border border-gray-200 bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2 className="font-semibold text-slate-900">Nguồn dữ liệu & Catalog demo</h2>
        <p className="text-sm font-medium text-emerald-700">Backend: {coreBackend===null?"Đang kiểm tra…":coreBackend==="local"?"Supabase Local (Docker)":"Supabase theo cấu hình (thường là Online)"}</p>
        <p className="text-sm text-slate-600">{mode === "docker" ? `Không gian Catalog demo (${location === "remote" ? "Remote" : "Local"})` : "Không gian nghiệp vụ chính — Supabase Online / Local theo môi trường"}</p>
      </div>
      <button type="button" role="switch" aria-label="Mở không gian Docker Local Catalog demo" aria-checked={mode === "docker"}
        disabled={busy || (mode === "supabase" && !ready)} onClick={toggle}
        className={`relative h-7 w-12 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${mode === "docker" ? "bg-emerald-600" : "bg-slate-300"}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${mode === "docker" ? "left-6" : "left-1"}`} />
      </button>
    </div>
    <button type="button" onClick={() => void refresh()} disabled={busy}
      className="mt-2 text-xs font-medium text-emerald-700 underline disabled:opacity-50">
      {busy ? "Đang kiểm tra…" : "Kiểm tra lại kết nối Docker"}
    </button>
    <p role="status" aria-live="polite" className={`mt-2 text-sm font-medium ${ready ? "text-emerald-700" : "text-amber-700"}`}>{busy ? "Đang kiểm tra kết nối Gateway…" : ready ? `Kết nối Docker thành công · ${checkedAt}` : `Docker chưa sẵn sàng${checkedAt ? ` · ${checkedAt}` : ""}`}</p>
    {mode === "docker" && <Link className="mt-2 inline-block text-sm text-emerald-700 underline" href="/settings/stores">Quản lý tenant Docker</Link>}
    {!configured && <p className="mt-2 text-xs text-slate-500">Docker chưa được cấu hình trong Admin: {diagnostic}. Với Docker local, chạy `npm run update` rồi khởi động lại Web Admin.</p>}
    {configured && !ready && <p role="status" className="mt-2 text-xs text-amber-700">Docker đã cấu hình nhưng chưa sẵn sàng: {diagnostic}</p>}
    <p className="mt-2 text-xs text-slate-500">Công tắc chỉ mở không gian demo Catalog, không đổi database đăng nhập hay nghiệp vụ của ba web. Để đổi backend local/cloud, đặt GREENPLUS_DOCKER trong .env.local rồi khởi động lại bằng npm run dev.</p>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
  </section>;
}
