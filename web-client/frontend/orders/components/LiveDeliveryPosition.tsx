"use client";

import { useEffect, useState } from "react";
import { freshDeliveryPosition, type DeliveryPosition } from "../../../../packages/location/delivery-fix.mjs";

export default function LiveDeliveryPosition({ orderId, storeId }: { orderId: string; storeId: string }) {
  const [position, setPosition] = useState<DeliveryPosition | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    let pending: AbortController | null = null;
    let forbidden = false;
    async function read() {
      if (!active || pending || forbidden || document.hidden || !navigator.onLine) return;
      const controller = new AbortController();
      pending = controller;
      try {
        const params = new URLSearchParams({ storeId });
        const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/position?${params}`, {
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        });
        if ([401, 403, 404].includes(response.status)) forbidden = true;
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (active && !controller.signal.aborted) {
          setUnavailable(false);
          setPosition(freshDeliveryPosition(data.position) ? data.position : null);
        }
      } catch {
        if (active && !controller.signal.aborted) { setUnavailable(true); setPosition(null); }
      } finally {
        if (pending === controller) pending = null;
      }
    }
    function offline() {
      pending?.abort();
      setPosition(null);
      setUnavailable(true);
    }
    function visibility() { if (document.hidden) offline(); else void read(); }
    const timer = setInterval(read, 8000);
    const expiry = setInterval(() => setPosition(row => freshDeliveryPosition(row) ? row : null), 1000);
    window.addEventListener("offline", offline);
    window.addEventListener("online", read);
    document.addEventListener("visibilitychange", visibility);
    void read();
    return () => {
      active = false;
      pending?.abort();
      clearInterval(timer);
      clearInterval(expiry);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", read);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [orderId, storeId]);
  return (
    <p role="status">
      {position ? (
        <>
          Vị trí lúc {new Date(position.captured_at).toLocaleTimeString("vi-VN")} · ±{Math.round(position.accuracy_m)} m ·{" "}
          <a className="underline" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(position.latitude + "," + position.longitude)}`}
            target="_blank" rel="noopener noreferrer">Mở trên bản đồ</a>
        </>
      ) : unavailable ? "Hiện không tải được vị trí giao hàng." : "Chưa có vị trí được chia sẻ gần đây."}
    </p>
  );
}
