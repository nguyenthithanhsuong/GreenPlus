import { THEME_BOOTSTRAP_SCRIPT } from "./theme-preference";

/** Server-rendered head script; no cookies, account state or extra requests. */
export default function ThemeBootstrap() {
  return <script id="greenplus-theme-init" dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />;
}
