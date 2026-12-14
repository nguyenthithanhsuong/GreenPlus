"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef } from "react";
import {
  Circle,
  MapContainer,
  Marker,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";
import { divIcon, type Marker as LeafletMarker } from "leaflet";
import styles from "./MiniAddressMap.module.css";

export type MapPinPoint = {
  latitude: number;
  longitude: number;
};

type MiniAddressMapProps = {
  pin: MapPinPoint;
  anchor: MapPinPoint;
  maxRadiusKm: number;
  onPinChange: (next: MapPinPoint) => void;
};

function createPinIcon() {
  return divIcon({
    className: "gp-customer-pin-wrapper",
    html: `<div class="${styles.pinMarker}" aria-hidden="true"><span></span></div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 34],
  });
}

function MapViewportController({ pin }: { pin: MapPinPoint }) {
  const map = useMap();
  const prevRef = useRef<string>("");

  useEffect(() => {
    const key = `${pin.latitude.toFixed(5)},${pin.longitude.toFixed(5)}`;
    if (prevRef.current === key) return;
    prevRef.current = key;
    map.setView([pin.latitude, pin.longitude], Math.max(map.getZoom(), 15), {
      animate: true,
    });
  }, [map, pin.latitude, pin.longitude]);

  return null;
}

function MapClickPicker({
  onPinChange,
}: {
  onPinChange: (next: MapPinPoint) => void;
}) {
  useMapEvents({
    click(event) {
      onPinChange({
        latitude: Number(event.latlng.lat.toFixed(6)),
        longitude: Number(event.latlng.lng.toFixed(6)),
      });
    },
  });
  return null;
}

export default function MiniAddressMap({
  pin,
  anchor,
  maxRadiusKm,
  onPinChange,
}: MiniAddressMapProps) {
  const markerRef = useRef<LeafletMarker | null>(null);
  const pinIcon = useMemo(() => createPinIcon(), []);

  const eventHandlers = useMemo(
    () => ({
      dragend() {
        const marker = markerRef.current;
        if (!marker) return;
        const pos = marker.getLatLng();
        onPinChange({
          latitude: Number(pos.lat.toFixed(6)),
          longitude: Number(pos.lng.toFixed(6)),
        });
      },
    }),
    [onPinChange],
  );

  return (
    <div className={styles.mapFrame}>
      <MapContainer
        center={[pin.latitude, pin.longitude]}
        zoom={15}
        scrollWheelZoom={false}
        className={styles.mapCanvas}
      >
        <TileLayer
          attribution="&copy; OpenStreetMap"
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Circle
          center={[anchor.latitude, anchor.longitude]}
          radius={Math.min(maxRadiusKm, 15) * 1000}
          pathOptions={{
            color: "#10b981",
            weight: 1.5,
            dashArray: "5 5",
            fillColor: "#10b981",
            fillOpacity: 0.06,
          }}
        />
        <Marker
          draggable
          ref={markerRef}
          position={[pin.latitude, pin.longitude]}
          icon={pinIcon}
          eventHandlers={eventHandlers}
        />
        <MapViewportController pin={pin} />
        <MapClickPicker onPinChange={onPinChange} />
      </MapContainer>
    </div>
  );
}
