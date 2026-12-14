"use client";

import { useEffect, useId, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import {
  accentSnapshot, applyAppearance, chooseAccent, chooseTheme, colorSchemeSnapshot,
  preferenceSnapshot, serverColorScheme, serverPreference, subscribeColorScheme, subscribePreference,
  type AccentPreference, type ThemePreference,
} from "./theme-preference";

export { normalizeAccent, normalizeTheme, type AccentPreference, type ThemePreference } from "./theme-preference";

export const ACCENT_OPTIONS: ReadonlyArray<{ id: AccentPreference; label: string; swatch: string }> = [
  { id: "emerald", label: "GreenPlus", swatch: "#13875e" },
  { id: "forest", label: "Rừng xanh", swatch: "#1b5e3a" },
  { id: "ocean", label: "Đại dương", swatch: "#0f766e" },
  { id: "amber", label: "Thu hoạch", swatch: "#b45309" },
  { id: "berry", label: "Mận chín", swatch: "#7e22ce" },
];

const THEME_OPTIONS = [
  { id: "light", label: "Sáng", Icon: Sun },
  { id: "dark", label: "Tối", Icon: Moon },
  { id: "system", label: "Hệ thống", Icon: Monitor },
] satisfies Array<{ id: ThemePreference; label: string; Icon: typeof Sun }>;

/** Preference state is shared by the app controller and account settings. */
export default function ThemePreferences({ control = false }: { control?: boolean }) {
  const id = useId();
  const preference = useSyncExternalStore(subscribePreference, preferenceSnapshot, serverPreference);
  const accent = useSyncExternalStore(subscribePreference, accentSnapshot, serverPreference);
  const systemDark = useSyncExternalStore(subscribeColorScheme, colorSchemeSnapshot, serverColorScheme);

  useEffect(() => {
    if (preference !== null && accent !== null) applyAppearance(preference, accent, systemDark);
  }, [preference, accent, systemDark]);

  if (!control) return null;

  return <section className="gp-theme-preferences" data-gp-theme-control aria-labelledby={`${id}-title`}>
    <div className="gp-theme-preferences-copy">
      <h2 id={`${id}-title`} className="gp-theme-preferences-title">Giao diện</h2>
      <p className="gp-theme-preferences-description">
        Áp dụng cho toàn bộ trang trong ứng dụng, tự động lưu trên trình duyệt này.
      </p>
    </div>
    <fieldset className="gp-theme-fieldset" disabled={preference === null}>
      <legend>Chế độ hiển thị</legend>
      <div className="gp-theme-options">
        {THEME_OPTIONS.map(({ id: value, label, Icon }) => <label className="gp-theme-option" key={value}>
          <input type="radio" name={`${id}-theme`} value={value} aria-label={label}
            checked={preference === value} onChange={() => chooseTheme(value)} />
          <Icon size={20} aria-hidden="true" />
          <span>{label}</span>
        </label>)}
      </div>
      <p className="gp-theme-preferences-description">Hệ thống tự chuyển theo cài đặt sáng/tối của thiết bị.</p>
    </fieldset>
    <div className="gp-accent-picker" role="radiogroup" aria-label="Chọn tông màu chủ đạo">
      <span className="gp-accent-label">Màu chủ đạo</span>
      <div className="gp-accent-swatches">
        {ACCENT_OPTIONS.map(option => <button key={option.id} type="button" role="radio"
          aria-checked={accent === option.id} disabled={accent === null}
          className={`gp-accent-chip${accent === option.id ? " gp-accent-chip-active" : ""}`}
          onClick={() => chooseAccent(option.id)}>
          <span className="gp-accent-dot" style={{ backgroundColor: option.swatch }} aria-hidden="true" />
          <span>{option.label}</span>
        </button>)}
      </div>
    </div>
  </section>;
}

export function ThemeSettings() {
  return <ThemePreferences control />;
}
