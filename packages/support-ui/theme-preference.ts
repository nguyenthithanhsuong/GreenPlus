export type ThemePreference = "light" | "dark" | "system";
export type AccentPreference = "emerald" | "forest" | "ocean" | "amber" | "berry";

export const THEME_STORAGE_KEY = "greenplus.theme.v1";
export const ACCENT_STORAGE_KEY = "greenplus.accent.v1";
const CHANGE_EVENT = "greenplus-theme-change";
const ACCENTS = ["emerald", "forest", "ocean", "amber", "berry"] as const;

export function normalizeTheme(value: unknown): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

export function normalizeAccent(value: unknown): AccentPreference {
  return ACCENTS.includes(value as AccentPreference) ? value as AccentPreference : "emerald";
}

export function resolveTheme(preference: ThemePreference, systemDark: boolean): "light" | "dark" {
  return preference === "dark" || (preference === "system" && systemDark) ? "dark" : "light";
}

// Only used if browser storage is blocked or full. Never stores account data.
const temporaryPreferences = new Map<string, string>();

function readPreference(key: string): string | null {
  if (typeof window === "undefined") return null;
  if (temporaryPreferences.has(key)) return temporaryPreferences.get(key)!;
  try { return window.localStorage.getItem(key); }
  catch { return null; }
}

export const preferenceSnapshot = () => normalizeTheme(readPreference(THEME_STORAGE_KEY));
export const accentSnapshot = () => normalizeAccent(readPreference(ACCENT_STORAGE_KEY));
// Avoid repainting a server fallback over the pre-paint script during hydration.
export const serverPreference = () => null;
export const colorSchemeSnapshot = () => window.matchMedia("(prefers-color-scheme: dark)").matches;
export const serverColorScheme = () => false;

export function applyAppearance(preference: ThemePreference, accent: AccentPreference, systemDark: boolean) {
  const root = document.documentElement;
  const resolved = resolveTheme(preference, systemDark);
  root.dataset.gpTheme = resolved;
  root.dataset.gpAccent = accent;
  root.style.colorScheme = resolved;
}

function savePreference(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
    temporaryPreferences.delete(key);
  } catch {
    temporaryPreferences.set(key, value);
  }
  applyAppearance(preferenceSnapshot(), accentSnapshot(), colorSchemeSnapshot());
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export const chooseTheme = (value: ThemePreference) => savePreference(THEME_STORAGE_KEY, normalizeTheme(value));
export const chooseAccent = (value: AccentPreference) => savePreference(ACCENT_STORAGE_KEY, normalizeAccent(value));

export function subscribePreference(onChange: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== THEME_STORAGE_KEY && event.key !== ACCENT_STORAGE_KEY) return;
    if (event.key === null) temporaryPreferences.clear();
    else temporaryPreferences.delete(event.key);
    onChange();
  };
  window.addEventListener("storage", storage);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

export function subscribeColorScheme(onChange: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

// Static code only: storage values are allowlisted, never interpolated as code.
export const THEME_BOOTSTRAP_SCRIPT = `(()=>{let t="system",a="emerald";try{t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});a=localStorage.getItem(${JSON.stringify(ACCENT_STORAGE_KEY)})}catch{}const d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);const r=document.documentElement;r.dataset.gpTheme=d?"dark":"light";r.dataset.gpAccent=${JSON.stringify(ACCENTS)}.includes(a)?a:"emerald";r.style.colorScheme=d?"dark":"light"})();`;
