"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

type Service = {
  project: string;
  service: string;
  name: string | null;
  state: string;
  health: string | null;
  publishedPorts: number[];
  dependencies: string[];
};
type Tenant = {
  storeId: string;
  tier: string;
  registryStatus: string;
  projectionSynced?: boolean;
};
type Snapshot = {
  provider: "supabase-online" | "docker-multitenant";
  ready: boolean;
  checkedAt: string;
  services: Service[] | null;
  tenants: Tenant[] | null;
};

export default function InfrastructureDashboard() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refresh = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setSnapshot(null);
    setError("");
    try {
      const timeout = AbortSignal.timeout(18_000);
      const response = await fetch("/api/platform/infrastructure", {
        cache: "no-store", signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (!response.ok) throw new Error();
      const next: Snapshot = await response.json();
      if (!signal?.aborted) setSnapshot(next);
    } catch {
      if (!signal?.aborted) setError("Không thể xác minh trạng thái hạ tầng.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-4 text-sm font-medium text-emerald-700">
        <button type="button" onClick={() => void refresh()} disabled={loading} className="underline disabled:opacity-50">
          Kiểm tra lại
        </button>
        <Link href="/system/data-sources" className="underline">Nguồn dữ liệu</Link>
        <Link href="/settings/stores" className="underline">Quản lý cửa hàng</Link>
      </div>
      {loading && <p role="status">Đang kiểm tra hạ tầng…</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {snapshot && (
        <section className="space-y-4">
          <p role="status">
            {snapshot.provider === "supabase-online" ? "Supabase Online" : "Canonical Docker Multi-tenancy"} ·{" "}
            {snapshot.ready ? "Sẵn sàng" : "Không sẵn sàng"} ·{" "}
            <time dateTime={snapshot.checkedAt}>{new Date(snapshot.checkedAt).toLocaleString("vi-VN")}</time>
          </p>
          {snapshot.provider === "supabase-online" ? (
            <p>Hạ tầng Canonical Docker không áp dụng cho Supabase Online.</p>
          ) : (
            <>
              {snapshot.services ? (
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-left text-sm">
                    <caption className="p-3 text-left font-semibold">Dịch vụ Docker</caption>
                    <thead>
                      <tr className="border-b">
                        <th className="p-3">Dịch vụ</th><th className="p-3">Dự án</th><th className="p-3">Trạng thái</th>
                        <th className="p-3">Health</th><th className="p-3">Cổng công bố</th><th className="p-3">Phụ thuộc</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.services.map(service => (
                        <tr key={`${service.project}/${service.service}`} className="border-b align-top last:border-0">
                          <th scope="row" className="whitespace-nowrap p-3 font-medium">{service.name ?? service.service}</th>
                          <td className="p-3">{service.project}</td><td className="p-3">{service.state}</td>
                          <td className="p-3">{service.health ?? "Không có dữ liệu"}</td>
                          <td className="p-3">{service.publishedPorts.join(", ") || "—"}</td>
                          <td className="p-3">{service.dependencies.join(", ") || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p role="status">Không đọc được thông tin container từ dịch vụ vận hành.</p>}
              <section aria-label="Tenant">
                <h2 className="font-semibold">Tenant đã đăng ký</h2>
                {snapshot.tenants ? (
                  snapshot.tenants.length === 0 ? <p>Chưa có tenant.</p> : (
                    <ul className="divide-y">
                      {snapshot.tenants.map(tenant => (
                        <li key={tenant.storeId} className="break-all py-2 text-sm">
                          {tenant.storeId} · {tenant.tier === "regular" ? "Basic" : tenant.tier} · {tenant.registryStatus} ·{" "}
                          {tenant.projectionSynced ? "Đã đồng bộ" : "Chưa xác minh đồng bộ"}
                        </li>
                      ))}
                    </ul>
                  )
                ) : <p role="status">Không đọc được registry tenant.</p>}
              </section>
            </>
          )}
        </section>
      )}
    </div>
  );
}
