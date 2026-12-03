"use client";

import { useEffect, useSyncExternalStore } from "react";

export type ThemePreference = "light" | "dark" | "system";
export type AccentPreference = "emerald" | "forest" | "ocean" | "amber" | "berry";

const STORAGE_KEY = "greenplus.theme.v1";
const ACCENT_STORAGE_KEY = "greenplus.accent.v1";

export const ACCENT_OPTIONS: ReadonlyArray<{
  id: AccentPreference;
  label: string;
  swatch: string;
}> = [
  { id: "emerald", label: "GreenPlus", swatch: "#087d49" },
  { id: "forest", label: "Rừng xanh", swatch: "#1b5e3a" },
  { id: "ocean", label: "Đại dương", swatch: "#0f766e" },
  { id: "amber", label: "Thu hoạch", swatch: "#b45309" },
  { id: "berry", label: "Mận chín", swatch: "#7e22ce" },
];

export function normalizeTheme(value: unknown): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

export function normalizeAccent(value: unknown): AccentPreference {
  return value === "forest" || value === "ocean" || value === "amber" || value === "berry"
    ? value
    : "emerald";
}

function applyTheme(value: ThemePreference) {
  const dark = value === "dark" || (value === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.gpTheme = dark ? "dark" : "light";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

function applyAccent(value: AccentPreference) {
  document.documentElement.dataset.gpAccent = value;
}

/**
 * Shared preference UI for every GreenPlus web portal.
 * The theme & accent are local appearance preferences only. They never touch
 * auth, cookies, server data, or create a cross-tenant identifier.
 */
function preferenceSnapshot(): ThemePreference {
  try { return normalizeTheme(localStorage.getItem(STORAGE_KEY)); }
  catch { return "system"; }
}

function accentSnapshot(): AccentPreference {
  try { return normalizeAccent(localStorage.getItem(ACCENT_STORAGE_KEY)); }
  catch { return "emerald"; }
}

function subscribePreference(onChange: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === ACCENT_STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", storage);
  window.addEventListener("greenplus-theme-change", onChange);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener("greenplus-theme-change", onChange);
  };
}

const serverPreference = (): ThemePreference => "system";
const serverAccent = (): AccentPreference => "emerald";

function subscribeColorScheme(onChange: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
const colorSchemeSnapshot = () => window.matchMedia("(prefers-color-scheme: dark)").matches;
const serverColorScheme = () => false;

export default function ThemePreferences({ control = false }: { control?: boolean }) {
  const preference = useSyncExternalStore(subscribePreference, preferenceSnapshot, serverPreference);
  const accent = useSyncExternalStore(subscribePreference, accentSnapshot, serverAccent);
  const systemPrefersDark = useSyncExternalStore(subscribeColorScheme, colorSchemeSnapshot, serverColorScheme);

  useEffect(() => {
    applyTheme(preference);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onSchemeChange = () => {
      if (preference === "system") applyTheme(preference);
    };
    media.addEventListener("change", onSchemeChange);
    return () => media.removeEventListener("change", onSchemeChange);
  }, [preference]);

  useEffect(() => {
    applyAccent(accent);
  }, [accent]);

  const isDark = preference === "dark" || (preference === "system" && systemPrefersDark);

  function choose(next: ThemePreference) {
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* local storage disabled */ }
    window.dispatchEvent(new Event("greenplus-theme-change"));
    applyTheme(next);
  }

  function chooseAccent(next: AccentPreference) {
    try { localStorage.setItem(ACCENT_STORAGE_KEY, next); } catch { /* local storage disabled */ }
    window.dispatchEvent(new Event("greenplus-theme-change"));
    applyAccent(next);
  }

  if (!control) return null;

  return <section className="gp-theme-preferences" data-gp-theme-control aria-labelledby="gp-theme-title">
    <div className="gp-theme-preferences-row">
      <div className="gp-theme-preferences-copy">
        <h2 id="gp-theme-title" className="gp-theme-preferences-title">Giao diện &amp; Màu sắc</h2>
        <p className="gp-theme-preferences-description">Chuyển sáng/tối và đổi tông màu chủ đạo, tự động lưu trên thiết bị này.</p>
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
    </div>

    <div className="gp-accent-picker" role="radiogroup" aria-label="Chọn tông màu chủ đạo">
      <span className="gp-accent-label">Màu chủ đạo</span>
      <div className="gp-accent-swatches">
        {ACCENT_OPTIONS.map((option) => {
          const active = accent === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`gp-accent-chip${active ? " gp-accent-chip-active" : ""}`}
              onClick={() => chooseAccent(option.id)}
            >
              <span
                className="gp-accent-dot"
                style={{ backgroundColor: option.swatch }}
                aria-hidden="true"
              />
              <span>{option.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  </section>;
}

/** Account settings reuse the same preference state as the app-wide controller. */
export function ThemeSettings() {
  return <ThemePreferences control />;
}
