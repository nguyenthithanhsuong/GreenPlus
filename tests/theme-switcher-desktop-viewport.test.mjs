import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

test('appearance control stays in settings with a touch target and visible keyboard focus', () => {
  const css = read('packages/support-ui/theme.css');
  assert.match(css, /\.gp-theme-option\s*\{[^}]*min-height:\s*76px/);
  assert.match(css, /\.gp-theme-option:has\(input:focus-visible\)\s*\{[^}]*outline:/);
  assert.doesNotMatch(css, /\.gp-theme-switcher\s*\{/);
  const control = read('packages/support-ui/ThemePreferences.tsx');
  assert.match(control, /type="radio"/);
  assert.match(control, /id: "system"/);
});

test('profile E2E checks rendered colors and an accessible toggle, without force click', () => {
  const e2e = read('tests/e2e/client-profile-appearance.spec.ts');
  assert.match(e2e, /expect\(choice\)\.toBeInViewport\(\)/);
  assert.match(e2e, /toHaveCSS\("background-color"/);
  assert.match(e2e, /toBeGreaterThanOrEqual\(4\.5\)/);
  assert.doesNotMatch(e2e, /force\s*:\s*true/);
});
