"use client";
import { useEffect, useSyncExternalStore } from "react";
import {
  applyAppearance,
  chooseAccent,
  accentSnapshot,
  colorSchemeSnapshot,
  preferenceSnapshot,
  serverColorScheme,
  serverPreference,
  subscribeColorScheme,
  subscribePreference,
} from "../../../../packages/support-ui/theme-preference";

/** Shipper uses one GreenPlus accent; saved light/dark preferences remain intact. */
export default function ShipperAppearance() {
  const preference = useSyncExternalStore(
    subscribePreference,
    preferenceSnapshot,
    serverPreference,
  );
  const accent = useSyncExternalStore(
    subscribePreference,
    accentSnapshot,
    serverPreference,
  );
  const systemDark = useSyncExternalStore(
    subscribeColorScheme,
    colorSchemeSnapshot,
    serverColorScheme,
  );
  useEffect(() => {
    if (preference === null || accent === null) return;
    if (accent !== "emerald") chooseAccent("emerald");
    else applyAppearance(preference, "emerald", systemDark);
  }, [preference, accent, systemDark]);
  return null;
}
