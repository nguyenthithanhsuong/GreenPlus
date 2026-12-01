"use client";

import { useEffect, useSyncExternalStore } from "react";

export type ThemePreference = "light" | "dark" | "system";
const STORAGE_KEY = "greenplus.theme.v1";

export function normalizeTheme(value: unknown): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

function applyTheme(value: ThemePreference) {
  const dark = value === "dark" || (value === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.gpTheme = dark ? "dark" : "light";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

/**
 * Shared preference UI for every GreenPlus web portal.
 * The theme is a local appearance preference only. It never touches auth,
 * cookies, server data, or creates a cross-tenant identifier.
 */
function preferenceSnapshot(): ThemePreference {
  try { return normalizeTheme(localStorage.getItem(STORAGE_KEY)); }
  catch { return "system"; }
}
function subscribePreference(onChange: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", storage);
  window.addEventListener("greenplus-theme-change", onChange);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener("greenplus-theme-change", onChange);
  };
}
const serverPreference = (): ThemePreference => "system";

export default function ThemePreferences() {
  const preference = useSyncExternalStore(subscribePreference, preferenceSnapshot, serverPreference);

  useEffect(() => {
    applyTheme(preference);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onSchemeChange = () => { if (preference === "system") applyTheme(preference); };
    media.addEventListener("change", onSchemeChange);
    return () => media.removeEventListener("change", onSchemeChange);
  }, [preference]);

  return null;
}

export function ThemeSettings() {
  const preference = useSyncExternalStore(subscribePreference, preferenceSnapshot, serverPreference);
  function choose(next: ThemePreference) {
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* local storage disabled */ }
    window.dispatchEvent(new Event("greenplus-theme-change"));
    applyTheme(next);
  }
  return <section className="gp-theme-settings" data-gp-theme-control aria-label="Cài đặt giao diện">
    <h2>Giao diện</h2>
    <p>Chọn chế độ hiển thị trên thiết bị này.</p>
    <div role="group" aria-label="Chọn chế độ giao diện" className="gp-theme-options">
      {([ ["light", "Sáng"], ["dark", "Tối"], ["system", "Theo thiết bị"] ] as const).map(([value, label]) =>
        <button key={value} type="button" aria-pressed={preference === value} onClick={() => choose(value)}>{label}</button>)}
    </div>
  </section>;
}
