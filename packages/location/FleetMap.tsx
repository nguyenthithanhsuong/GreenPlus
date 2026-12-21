"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export type FleetPoint = { lat: number; lng: number; label: string; accuracy?: number };

export default function FleetMap({ points, focus, focusVersion, road }: {
  points: FleetPoint[]; focus: FleetPoint | null; focusVersion: number; road?: { lat: number; lng: number }[];
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef<L.LayerGroup | null>(null);
  const centered = useRef(false);
  const [tileError, setTileError] = useState(false);
  useEffect(() => {
    if (!container.current) return;
    const instance = L.map(container.current, { scrollWheelZoom: false }).setView([16, 108], 5);
    map.current = instance;
    markers.current = L.layerGroup().addTo(instance);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      maxZoom: 19,
    }).on("tileerror", () => setTileError(true)).on("load", () => setTileError(false)).addTo(instance);
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(container.current);
    return () => {
      observer.disconnect();
      instance.remove();
      map.current = null;
      markers.current = null;
      centered.current = false;
    };
  }, []);
  useEffect(() => {
    const layer = markers.current;
    if (!layer) return;
    layer.clearLayers();
    for (const point of points) {
      const tooltip = document.createElement("span");
      tooltip.textContent = point.label;
      L.circleMarker([point.lat, point.lng], { radius: 8, color: point.accuracy ? "#155e75" : "#047857" })
        .bindTooltip(tooltip).addTo(layer);
      if (point.accuracy) L.circle([point.lat, point.lng], { radius: point.accuracy, weight: 1 }).addTo(layer);
    }
    if (road?.length) L.polyline(road.map(({ lat, lng }) => [lat, lng]), { color: "#047857" }).addTo(layer);
    if (!centered.current && points.length) {
      map.current?.fitBounds(L.latLngBounds(points.map(point => L.latLng(point.lat, point.lng))), { maxZoom: 15, padding: [20, 20] });
      centered.current = true;
    }
  }, [points, road]);
  useEffect(() => {
    if (focus && focusVersion) map.current?.setView([focus.lat, focus.lng], 16);
    // A coordinate update does not move the viewport without an explicit selection.
  }, [focus, focusVersion]);
  return (
    <div>
      <div ref={container} className="h-96 rounded-xl" aria-label="Bản đồ giao hàng" />
      {tileError && <p role="status">Một số ô bản đồ chưa tải được. Danh sách vị trí vẫn khả dụng.</p>}
    </div>
  );
}
