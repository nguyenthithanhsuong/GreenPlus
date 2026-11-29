import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

test('desktop theme dropdown opens downward, not above the 96px fixed trigger', () => {
  const css = read('packages/support-ui/theme.css');
  assert.match(css, /@media\s*\(min-width:\s*1024px\)\s*\{[\s\S]*?\.gp-theme-switcher\s*\{[^}]*top:\s*96px;[^}]*\}[\s\S]*?\.gp-theme-options\s*\{[^}]*top:\s*calc\(100%\s*\+\s*8px\);[^}]*bottom:\s*auto;/);
  assert.match(css, /\.gp-theme-options\s*\{[^}]*bottom:\s*calc\(100%\s*\+\s*8px\)/);
});

test('cross-app E2E checks menu items are in viewport, without force click', () => {
  const e2e = read('tests/e2e/theme-preferences.spec.ts');
  assert.match(e2e, /\[390,768,1366\]/);
  assert.match(e2e, /expect\(darkOption\)\.toBeInViewport\(\)/);
  assert.match(e2e, /expect\(lightOption\)\.toBeInViewport\(\)/);
  assert.doesNotMatch(e2e, /force\s*:\s*true/);
});
