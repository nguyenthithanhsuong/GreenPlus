import { THEME_BOOTSTRAP_SCRIPT } from "../../../../packages/support-ui/theme-preference";

export default function ShipperThemeBootstrap() {
  return (
    <script
      id="greenplus-theme-init"
      dangerouslySetInnerHTML={{
        __html:
          THEME_BOOTSTRAP_SCRIPT +
          ';document.documentElement.dataset.gpAccent="emerald";',
      }}
    />
  );
}
