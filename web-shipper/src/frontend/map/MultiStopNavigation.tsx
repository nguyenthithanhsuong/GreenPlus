"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { validDeliveryFix, type DeliveryFix } from "../../../../packages/location/delivery-fix.mjs";
import type { FleetPoint } from "../../../../packages/location/FleetMap";
import type { Delivery } from "../../lib/delivery-types";

const RouteMap = dynamic(() => import("../../../../packages/location/FleetMap"), { ssr: false });
type Route = { meters: number; seconds: number; points: { lat: number; lng: number }[]; stops: FleetPoint[] };

export default function MultiStopNavigation({ orders, currentFix }: { orders: Delivery[]; currentFix: DeliveryFix | null }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [gpsOrigin, setGpsOrigin] = useState(false);
  const [result, setResult] = useState<{ key: string; route: Route } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const available = orders.filter(order => ["assigned", "picked_up", "delivering"].includes(order.status));
  const orderIds = selected.filter(id => available.some(order => order.order_id === id));
  const key = orderIds.map(id => id + ":" + available.find(order => order.order_id === id)?.status).join(",") + gpsOrigin;
  useEffect(() => () => pending.current?.abort(), [key]);
  const route = result?.key === key ? result.route : null;
  async function calculate() {
    if (gpsOrigin && !validDeliveryFix(currentFix)) {
      setError("Vị trí thiết bị chưa cập nhật. Hãy dùng điểm lấy đã lưu hoặc thử lại.");
      return;
    }
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/shipper/navigation", {
        method: "POST", headers: { "Content-Type": "application/json" },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(16000)]),
        body: JSON.stringify({ orderIds, origin: gpsOrigin ? currentFix : null }),
      });
      if (!response.ok) throw Error();
      const value: Route = await response.json();
      if (!controller.signal.aborted) setResult({ key, route: value });
    } catch {
      if (!controller.signal.aborted) setError("Không tính được tuyến. Kiểm tra các điểm đã lưu và thử lại.");
    } finally {
      if (pending.current === controller) setBusy(false);
    }
  }
  if (available.length < 2) return null;
  return (
    <details className="rounded-xl border p-3">
      <summary>Tuyến nhiều điểm</summary>
      <p>Chọn từ 2 đến 5 đơn theo thứ tự muốn đi. Tuyến dùng các điểm đã lưu của đơn.</p>
      {available.map(order => (
        <label key={order.order_id} className="block">
          <input type="checkbox" checked={orderIds.includes(order.order_id)} disabled={!orderIds.includes(order.order_id) && orderIds.length >= 5}
            onChange={event => setSelected(event.target.checked ? [...orderIds, order.order_id] : orderIds.filter(id => id !== order.order_id))} />
          {" "}#{order.order_id.slice(0, 8)}
        </label>
      ))}
      <label className="block"><input type="checkbox" checked={gpsOrigin} disabled={busy}
        onChange={event => setGpsOrigin(event.target.checked)} /> Dùng vị trí thiết bị làm điểm xuất phát</label>
      <button type="button" className="underline" disabled={busy || orderIds.length < 2} onClick={() => void calculate()}>
        {busy ? "Đang tính…" : "Tính tuyến đường"}
      </button>
      {error && <p role="alert">{error}</p>}
      {route && (
        <section>
          <p>{(route.meters / 1000).toFixed(1)} km · khoảng {Math.ceil(route.seconds / 60)} phút</p>
          <ol className="list-decimal pl-5">{route.stops.map((stop, index) => <li key={index}>{stop.label}</li>)}</ol>
          <RouteMap key={key} points={route.stops} road={route.points} focus={null} focusVersion={0} />
        </section>
      )}
    </details>
  );
}
