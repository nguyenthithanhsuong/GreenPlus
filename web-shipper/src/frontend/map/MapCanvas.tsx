"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  useMap,
  useMapEvents,
  CircleMarker,
} from "react-leaflet";
import { divIcon, latLngBounds, type LatLngExpression } from "leaflet";
import type { GeoPoint } from "../../lib/map-helpers.mjs";
import styles from "./MapCanvas.module.css";

// Only a map viewport fallback, never a claimed pickup or delivery location.
const defaultViewport: LatLngExpression = [10.8231, 106.6297];
function icon(symbol: string, style: string) {
  // Fixed symbols, never interpolated from database/user-controlled input.
  return divIcon({
    className: styles.marker,
    html: `<div class="${styles.markerInner} ${style}">${symbol}</div>`,
    iconSize: [38, 42],
    iconAnchor: [19, 40],
    popupAnchor: [0, -36],
  });
}
const storeIcon = icon("A", styles.pickup);
const destinationIcon = icon("B", styles.dropoff);

function MapClick({
  kind,
  onPick,
}: {
  kind: "pickup" | "dropoff" | null;
  onPick: (p: GeoPoint) => void;
}) {
  useMapEvents({
    click(e) {
      if (kind) onPick({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
  });
  return null;
}

function FitBounds({
  pickup,
  dropoff,
  gps,
  focusRequest,
}: {
  pickup: GeoPoint | null;
  dropoff: GeoPoint | null;
  gps: GeoPoint | null;
  focusRequest: number;
}) {
  const map = useMap();
  const locations = useMemo(
    () => [pickup, dropoff].filter((p): p is GeoPoint => p !== null),
    [pickup, dropoff],
  );
  useEffect(() => {
    if (locations.length === 2)
      map.fitBounds(
        latLngBounds(locations.map((p) => [p.lat, p.lng] as [number, number])),
        { padding: [35, 35], maxZoom: 15, animate: false },
      );
    else if (locations.length === 1)
      map.setView([locations[0].lat, locations[0].lng], 14, { animate: false });
  }, [map, locations]);
  const handledFocus = useRef(0);
  useEffect(() => {
    if (!gps || !focusRequest || focusRequest === handledFocus.current) return;
    handledFocus.current = focusRequest;
    map.setView([gps.lat, gps.lng], 15, { animate: false });
  }, [map, gps, focusRequest]);
  useEffect(() => {
    let active = true;
    const observer = new ResizeObserver(() => {
      if (active) map.invalidateSize({ pan: false, animate: false });
    });
    observer.observe(map.getContainer());
    return () => { active = false; observer.disconnect(); };
  }, [map]);
  return null;
}

export default function MapCanvas({
  pickup,
  dropoff,
  gps,
  picking,
  onPick,
  road,
  temporaryPickup,
  temporaryDropoff,
  focusRequest,
}: {
  pickup: GeoPoint | null;
  dropoff: GeoPoint | null;
  gps: GeoPoint | null;
  picking: "pickup" | "dropoff" | null;
  onPick: (p: GeoPoint) => void;
  road: GeoPoint[] | null;
  temporaryPickup: boolean;
  temporaryDropoff: boolean;
  focusRequest: number;
}) {
  const [tileError, setTileError] = useState(false);
  const [tileLoading, setTileLoading] = useState(true);
  const center: LatLngExpression = pickup
    ? [pickup.lat, pickup.lng]
    : dropoff
      ? [dropoff.lat, dropoff.lng]
      : gps
        ? [gps.lat, gps.lng]
        : defaultViewport;
  return (
    <div className={styles.frame}>
      <MapContainer
        center={center}
        zoom={pickup || dropoff || gps ? 13 : 11}
        scrollWheelZoom={false}
        zoomAnimation={false}
        fadeAnimation={false}
        markerZoomAnimation={false}
        className={`${styles.canvas} ${picking ? styles.picking : ""}`}
        zoomControl
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>'
          eventHandlers={{ loading: () => setTileLoading(true), load: () => setTileLoading(false), tileerror: () => { setTileError(true); setTileLoading(false); } }}
        />
        <MapClick kind={picking} onPick={onPick} />
        <FitBounds
          pickup={pickup}
          dropoff={dropoff}
          gps={gps}
          focusRequest={focusRequest}
        />
        {pickup && (
          <Marker position={[pickup.lat, pickup.lng]} icon={storeIcon}>
            <Popup>
              {temporaryPickup
                ? "Điểm lấy hàng (ghim tạm, chưa lưu)"
                : "A · Điểm lấy hàng của cửa hàng"}
            </Popup>
          </Marker>
        )}
        {dropoff && (
          <Marker position={[dropoff.lat, dropoff.lng]} icon={destinationIcon}>
            <Popup>
              {temporaryDropoff
                ? "Điểm giao hàng (ghim tạm, chưa lưu)"
                : "B · Điểm giao trong đơn hàng"}
            </Popup>
          </Marker>
        )}
        {gps && (
          <CircleMarker
            center={[gps.lat, gps.lng]}
            radius={10}
            pathOptions={{
              color: "#155e75",
              weight: 3,
              fillColor: "#22d3ee",
              fillOpacity: 0.8,
            }}
          >
            <Popup>Vị trí GPS của thiết bị</Popup>
          </CircleMarker>
        )}
        {/* No fictitious straight-line route. Only real routing geometry may be drawn. */}
        {road && road.length > 1 && (
          <Polyline
            positions={road.map((p) => [p.lat, p.lng] as [number, number])}
            pathOptions={{ color: "#047857", weight: 6, opacity: 0.85 }}
          />
        )}
      </MapContainer>
      {tileLoading && !tileError && <span role="status" className={styles.tileLoading}>Đang tải bản đồ nền…</span>}
      {tileError && (
        <p role="status" className={styles.tileError}>
          Một số ô bản đồ chưa tải được. Bạn vẫn có thể mở chỉ đường bằng Google
          Maps.
        </p>
      )}
    </div>
  );
}
