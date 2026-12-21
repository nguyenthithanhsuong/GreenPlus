"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import AdminShell from "../../../../web-admin/frontend/shared/AdminShell";
import { freshDeliveryPosition } from "../../../../packages/location/delivery-fix.mjs";
import type { FleetPoint } from "../../../../packages/location/FleetMap";

const FleetMap = dynamic(() => import("../../../../packages/location/FleetMap"), { ssr: false });
type Row = {
  order_id: string; shipper_name: string; store_name: string; status: string;
  pickup_latitude: number | null; pickup_longitude: number | null;
  dropoff_latitude: number | null; dropoff_longitude: number | null; position: unknown;
};
type Candidate = { user_id: string; shipper_name: string; available: boolean; active_deliveries: number; position: unknown };
type Route = { id: string; meters: number; seconds: number; expiresAt: number };
function point(lat: number | null, lng: number | null, label: string): FleetPoint | null {
  return lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng, label } : null;
}

export default function FleetPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState("Đang tải đơn giao…");
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState<FleetPoint | null>(null);
  const [focusVersion, setFocusVersion] = useState(0);
  const [clock, setClock] = useState(0);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [store, setStore] = useState<string | null>(null);
  const [ranking, setRanking] = useState<{storeId: string; routes: Route[]; status: string} | null>(null);
  const [rankingBusy, setRankingBusy] = useState(false);
  const recommendation = useRef<AbortController | null>(null);
  function clearRanking() {
    recommendation.current?.abort();
    setRanking(null);
    setRankingBusy(false);
  }
  useEffect(() => {
    let active = true;
    let pending: AbortController | null = null;
    let currentStore: string | null = null;
    async function poll() {
      if (!active || pending || document.hidden || !navigator.onLine) return;
      const controller = new AbortController();
      pending = controller;
      try {
        const response = await fetch("/api/deliveries/live", {
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
        });
        const data = await response.json();
        if (!active || controller.signal.aborted) return;
        if (!response.ok || typeof data.storeId !== "string" || !Array.isArray(data.items) ||
            !Array.isArray(data.dispatch?.items)) throw Error();
        if (currentStore !== data.storeId) {
          setFocus(null);
          clearRanking();
        }
        currentStore = data.storeId;
        setStore(data.storeId);
        setClock(Date.now());
        setRows(data.items);
        setCandidates(data.dispatch.items);
        setStatus(data.items.length || data.dispatch.items.length ? "" : "Cửa hàng chưa có người giao hoặc nhiệm vụ đang thực hiện.");
      } catch {
        if (active && !controller.signal.aborted) {
          setRows([]);
          setCandidates([]);
          setStore(null);
          clearRanking();
          setFocus(null);
          setStatus("Không thể đọc vị trí giao hàng hoặc quyền truy cập đã thay đổi.");
        }
      } finally {
        if (pending === controller) pending = null;
      }
    }
    function pause() {
      pending?.abort();
      setRows([]);
      setCandidates([]);
      setStore(null);
      clearRanking();
      setFocus(null);
      setStatus("Đang chờ kết nối để tải lại vị trí.");
    }
    function visibility() { if (document.hidden) pause(); else void poll(); }
    const interval = setInterval(poll, 8000);
    const expiry = setInterval(() => setClock(Date.now()), 1000);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("offline", pause);
    window.addEventListener("online", poll);
    void poll();
    return () => {
      active = false;
      pending?.abort();
      recommendation.current?.abort();
      clearInterval(interval);
      clearInterval(expiry);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("offline", pause);
      window.removeEventListener("online", poll);
    };
  }, []);
  async function calculateRoutes() {
    if (!store || rankingBusy) return;
    const controller = new AbortController();
    recommendation.current = controller;
    setRanking(null);
    setRankingBusy(true);
    try {
      const response = await fetch("/api/deliveries/live", { method:"POST", cache:"no-store",
        signal: AbortSignal.any([controller.signal,AbortSignal.timeout(8500)]) });
      const data = await response.json();
      if (!response.ok || data.storeId !== store || !Array.isArray(data.routes)) throw Error();
      if (!controller.signal.aborted) setRanking(data);
    } catch {
      if (!controller.signal.aborted) setRanking({ storeId:store, status:"unavailable", routes:[] });
    } finally {
      if (recommendation.current === controller) {
        recommendation.current = null;
        setRankingBusy(false);
      }
    }
  }
  const visible = useMemo(() => rows.filter(row => `${row.order_id} ${row.shipper_name} ${row.store_name} ${row.status}`
    .toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi"))).map(row => {
    const fix = freshDeliveryPosition(row.position, clock) ? row.position : null;
    const gps = fix ? { lat: fix.latitude, lng: fix.longitude, label: row.shipper_name, accuracy: fix.accuracy_m } : null;
    return { row, fix, gps, pickup: point(row.pickup_latitude, row.pickup_longitude, `Lấy hàng · ${row.store_name}`),
      dropoff: point(row.dropoff_latitude, row.dropoff_longitude, `Giao hàng · #${row.order_id.slice(0, 8)}`) };
  }), [rows, query, clock]);
  const visibleCandidates = candidates.filter(row => row.shipper_name.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi")))
    .map(row => ({ row, fix: freshDeliveryPosition(row.position, clock) ? row.position : null }));
  const points = [
    ...visible.flatMap(({ gps, pickup, dropoff }) => [gps, pickup, dropoff].filter(p => p !== null)),
    ...visibleCandidates.flatMap(({ row, fix }) => fix ? [{ lat:fix.latitude, lng:fix.longitude,
      accuracy:fix.accuracy_m, label:`Nhận đơn · ${row.shipper_name}` }] : []),
  ];
  const freshRoutes = ranking?.storeId === store ? ranking.routes.filter(route =>
    route.expiresAt > clock && candidates.some(row => row.user_id === route.id && row.available &&
      row.active_deliveries === 0 && freshDeliveryPosition(row.position,clock))) : [];
  return (
    <AdminShell title="Vị trí giao hàng" description="Điểm lấy, điểm giao và vị trí đang được chia sẻ trong cửa hàng hiện tại.">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <FleetMap points={points} focus={focus} focusVersion={focusVersion} />
        <section className="space-y-3">
          <label className="block">Tìm người giao, đơn hàng, cửa hàng hoặc trạng thái
            <input value={query} onChange={event => setQuery(event.target.value)} className="block w-full rounded-lg border p-2" />
          </label>
          {status && <p role="status">{status}</p>}
          {!status && !visible.length && <p>Không tìm thấy đơn phù hợp.</p>}
          <ul className="divide-y">
            {visible.map(({ row, fix, gps, pickup, dropoff }) => (
              <li key={row.order_id} className="space-y-1 py-2">
                <p className="font-semibold">{row.shipper_name} · #{row.order_id.slice(0, 8)} · {row.status}</p>
                <p>{fix ? `Cập nhật ${new Date(fix.captured_at).toLocaleTimeString("vi-VN")} · ±${Math.round(fix.accuracy_m)} m` : "Chưa có GPS mới"}</p>
                <div className="flex flex-wrap gap-3">
                  {[[gps, "Người giao"], [pickup, "Điểm lấy"], [dropoff, "Điểm giao"]].map(([candidate, label]) =>
                    typeof candidate === "object" && typeof label === "string" && <button key={label} type="button" disabled={!candidate}
                      className="underline disabled:opacity-50" onClick={() => { setFocus(candidate); setFocusVersion(v => v + 1); }}>{label}</button>)}
                </div>
              </li>
            ))}
          </ul>
          {store && <section className="space-y-2">
            <h2 className="font-semibold">Người giao trong cửa hàng</h2>
            <button type="button" className="underline" onClick={() => void calculateRoutes()} disabled={rankingBusy}>
              {rankingBusy ? "Đang tính tuyến…" : "Xếp hạng theo thời gian đến điểm lấy"}
            </button>
            {ranking && <div role="status">
              {freshRoutes.length ? <ol>
                {freshRoutes.map(route => <li key={route.id}>
                  {candidates.find(row => row.user_id === route.id)?.shipper_name} · {Math.ceil(route.seconds/60)} phút · {(route.meters/1000).toFixed(1)} km
                </li>)}
              </ol> : <p>
                {ranking.status === "missing_pickup" ? "Cửa hàng thiếu tọa độ lấy hàng."
                  : ranking.status === "no_fresh_available_shippers" ? "Chưa có người rảnh đang chia sẻ GPS mới."
                    : ranking.status === "pickup_changed" ? "Điểm lấy hàng đã thay đổi. Hãy tính lại tuyến."
                    : ranking.status === "ready" ? "Đề xuất đã hết hạn. Hãy tính lại tuyến."
                      : "Chưa tính được tuyến đường. Có thể phân công thủ công."}
              </p>}
              {!!freshRoutes.length && <p>Xếp hạng theo đường bộ trong tối đa 6 người rảnh được lọc sơ bộ theo khoảng cách thẳng. Chỉ hiển thị tuyến tính được; đây là đề xuất, không phải phân công.</p>}
            </div>}
            <ul className="divide-y">
              {visibleCandidates.map(({ row, fix }) => <li key={row.user_id} className="py-2">
                <p>{row.shipper_name} · {row.available ? "Sẵn sàng" : "Tạm nghỉ"} · {row.active_deliveries} đơn đang giữ</p>
                <button type="button" className="underline disabled:opacity-50" disabled={!fix} onClick={() => {
                  if (!fix) return;
                  setFocus({lat:fix.latitude,lng:fix.longitude,label:row.shipper_name,accuracy:fix.accuracy_m});
                  setFocusVersion(v => v + 1);
                }}>
                  {fix ? `GPS ${new Date(fix.captured_at).toLocaleTimeString("vi-VN")} · ±${Math.round(fix.accuracy_m)} m` : "Chưa có GPS mới"}
                </button>
              </li>)}
            </ul>
          </section>}
        </section>
      </div>
    </AdminShell>
  );
}
