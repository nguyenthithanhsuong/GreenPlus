"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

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

export default function ThemePreferences({ control = true }: { control?: boolean }) {
  const preference = useSyncExternalStore(subscribePreference, preferenceSnapshot, serverPreference);
  const [systemPrefersDark, setSystemPrefersDark] = useState(false);

  useEffect(() => {
    applyTheme(preference);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemPrefersDark(media.matches);
    const onSchemeChange = () => {
      setSystemPrefersDark(media.matches);
      if (preference === "system") applyTheme(preference);
    };
    media.addEventListener("change", onSchemeChange);
    return () => media.removeEventListener("change", onSchemeChange);
  }, [preference]);

  const isDark = preference === "dark" || (preference === "system" && systemPrefersDark);

  function choose(next: ThemePreference) {
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* local storage disabled */ }
    window.dispatchEvent(new Event("greenplus-theme-change"));
    applyTheme(next);
  }

  if (!control) return null;

  return <section className="gp-theme-preferences" data-gp-theme-control aria-labelledby="gp-theme-title">
    <div className="gp-theme-preferences-copy">
      <h2 id="gp-theme-title" className="gp-theme-preferences-title">Giao diện</h2>
      <p className="gp-theme-preferences-description">Chọn giao diện sáng hoặc tối trên thiết bị này.</p>
    </div>
    <button
      className="gp-theme-toggle"
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? "Tắt giao diện tối" : "Bật giao diện tối"}
      onClick={() => choose(isDark ? "light" : "dark")}
    >
      <span className="gp-theme-toggle-icon" aria-hidden="true">{isDark ? "☾" : "☼"}</span>
      <span>{isDark ? "Đang bật tối" : "Đang bật sáng"}</span>
    </button>
  </section>;
}
