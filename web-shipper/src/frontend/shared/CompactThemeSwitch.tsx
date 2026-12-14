"use client";
import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import {
  chooseTheme,
  colorSchemeSnapshot,
  preferenceSnapshot,
  resolveTheme,
  serverColorScheme,
  serverPreference,
  subscribeColorScheme,
  subscribePreference,
} from "../../../../packages/support-ui/theme-preference";
import styles from "./CompactThemeSwitch.module.css";

export default function CompactThemeSwitch() {
  const preference = useSyncExternalStore(
    subscribePreference,
    preferenceSnapshot,
    serverPreference,
  );
  const systemDark = useSyncExternalStore(
    subscribeColorScheme,
    colorSchemeSnapshot,
    serverColorScheme,
  );
  const dark =
    preference !== null && resolveTheme(preference, systemDark) === "dark";
  return (
    <div className={styles.row} data-gp-theme-control>
      <span className={styles.label}>
        {dark ? (
          <Moon size={19} aria-hidden="true" />
        ) : (
          <Sun size={19} aria-hidden="true" />
        )}{" "}
        Chế độ tối
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={dark}
        aria-label={dark ? "Tắt chế độ tối" : "Bật chế độ tối"}
        disabled={preference === null}
        onClick={() => chooseTheme(dark ? "light" : "dark")}
        className={styles.switch}
      >
        <span className={styles.track} aria-hidden="true">
          <span className={styles.thumb} />
        </span>
      </button>
    </div>
  );
}
