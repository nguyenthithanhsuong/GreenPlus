import { useEffect, useRef, useState } from "react";
import { validDeliveryFix, maxVisibleAgeMs, type DeliveryFix } from "../../../../packages/location/delivery-fix.mjs";

type Target = { orderId: string; storeId?: string | null } | { orderId?: never; storeId: string };
type Status = "locating" | "sending" | "live" | "stale" | "poor" | "denied" | "offline" | "paused";
const interval = 6000;
const pendingStops = new WeakMap<Target, Promise<boolean>>();

function positionEndpoint(target: Target) {
  return target.orderId
    ? `/api/shipper/deliveries/${encodeURIComponent(target.orderId)}/position`
    : "/api/shipper/availability/position";
}

export function clearSharedPosition(target: Target) {
  const pending = pendingStops.get(target);
  if (pending) return pending;
  const stop = fetch(positionEndpoint(target), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ storeId: target.storeId, stop: true }),
    keepalive: true,
    signal: AbortSignal.timeout(5000),
  }).then(response => response.ok, () => false);
  pendingStops.set(target,stop);
  void stop.then(confirmed => {
    if (!confirmed) pendingStops.delete(target);
  });
  return stop;
}

export function useDeliverySharing(target: Target | null, onRevoked: () => void) {
  const [status, setStatus] = useState<Status>("locating");
  const [fix, setFix] = useState<DeliveryFix | null>(null);
  const [acknowledged, setAcknowledged] = useState<string | null>(null);
  const revoked = useRef(onRevoked);
  useEffect(() => { revoked.current = onRevoked; }, [onRevoked]);

  useEffect(() => {
    if (!target) return;
    setAcknowledged(null);
    setFix(null);
    const { storeId } = target;
    const consent = target;
    const endpoint = positionEndpoint(target);
    const geolocation = navigator.geolocation;
    if (!window.isSecureContext || !geolocation) {
      setStatus("denied");
      return;
    }
    let alive = true;
    let watch: number | null = null;
    let generation = 0;
    let latest: DeliveryFix | null = null;
    let lastSent = "";
    let nextSend = 0;
    let pending: AbortController | null = null;
    let lastAck = 0;
    let attemptedPublish = false;
    let nextStationaryCheck = 0;
    const deviceOptions = { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 };

    function clearWatch() {
      generation++;
      if (watch !== null) geolocation.clearWatch(watch);
      watch = null;
      latest = null;
      pending?.abort();
    }
    async function publish() {
      if (!alive || document.hidden || pending || !navigator.onLine || Date.now() < nextSend
        || !latest || latest.capturedAt === lastSent || !validDeliveryFix(latest)) return;
      const sample = latest;
      const controller = new AbortController();
      pending = controller;
      attemptedPublish = true;
      nextSend = Date.now() + interval;
      if (!lastAck) setStatus("sending");
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...sample, storeId }),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(7000)]),
        });
        if (!alive || controller.signal.aborted) return;
        if ([401, 403, 404].includes(response.status)) {
          clearWatch();
          revoked.current();
          return;
        }
        if (response.status === 400) {
          lastSent = sample.capturedAt;
          setStatus("stale");
          return;
        }
        const result = await response.json();
        if (!alive || controller.signal.aborted) return;
        const recorded = typeof result.recorded_at === "string" ? Date.parse(result.recorded_at) : NaN;
        if (!response.ok || result.accepted !== true || !Number.isFinite(recorded)) throw new Error();
        lastSent = sample.capturedAt;
        lastAck = Math.min(recorded, Date.parse(sample.capturedAt));
        setAcknowledged(result.recorded_at);
        if (latest) setStatus("live");
      } catch {
        if (alive && !controller.signal.aborted) {
          nextSend = Date.now() + 2 * interval;
          setStatus(navigator.onLine ? "stale" : "offline");
        }
      } finally {
        if (pending === controller) pending = null;
      }
    }
    function observe(current: number) {
      return (position: GeolocationPosition) => {
        if (!alive || current !== generation || document.hidden) return;
        const accuracy = position.coords.accuracy;
        const sample = {
          latitude: position.coords.latitude, longitude: position.coords.longitude,
          accuracy,
          capturedAt: Number.isFinite(position.timestamp) ? new Date(position.timestamp).toISOString() : "",
        };
        if (!validDeliveryFix(sample)) {
          latest = null;
          setFix(null);
          setStatus(accuracy > 100 ? "poor" : "stale");
          return;
        }
        if (latest && Date.parse(sample.capturedAt) <= Date.parse(latest.capturedAt)) return;
        latest = sample;
        setFix(sample);
        void publish();
      };
    }
    function deviceError(current: number) {
      return (error: GeolocationPositionError) => {
        if (!alive || current !== generation) return;
        latest = null;
        setFix(null);
        if (error.code === 1) clearWatch();
        setStatus(error.code === 1 ? "denied" : "stale");
      };
    }
    function startWatch() {
      if (document.hidden || watch !== null) return;
      const current = ++generation;
      nextStationaryCheck = Date.now() + 20000;
      setStatus(navigator.onLine ? "locating" : "offline");
      watch = geolocation.watchPosition(observe(current), deviceError(current), deviceOptions);
    }
    function visibility() {
      if (document.hidden) {
        clearWatch();
        setFix(null);
        setStatus("paused");
      } else startWatch();
    }
    function offline() { setStatus("offline"); }
    function online() { setStatus("locating"); startWatch(); void publish(); }
    function leavePage() {
      clearWatch();
      void clearSharedPosition(consent);
      revoked.current();
    }
    const timer = setInterval(() => {
      if (document.hidden || !navigator.onLine) return;
      const now = Date.now();
      // Browsers may omit watch callbacks while stationary. Request a fresh fix
      // before expiring the current one, while the same consent and watch remain active.
      if (watch !== null && now >= nextStationaryCheck &&
          (!latest || now - Date.parse(latest.capturedAt) >= 20000)) {
        nextStationaryCheck = now + 20000;
        const current = generation;
        geolocation.getCurrentPosition(observe(current), error => {
          if (error.code === 1) deviceError(current)(error);
        }, deviceOptions);
      }
      if (lastAck && Date.now() - lastAck >= maxVisibleAgeMs) {
        setStatus(current => current === "live" ? "stale" : current);
      }
      void publish();
    }, 1000);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    window.addEventListener("pagehide", leavePage);
    startWatch();
    return () => {
      alive = false;
      clearWatch();
      if (attemptedPublish) void clearSharedPosition(consent);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      window.removeEventListener("pagehide", leavePage);
    };
  }, [target]);
  return { status, fix, acknowledged };
}
