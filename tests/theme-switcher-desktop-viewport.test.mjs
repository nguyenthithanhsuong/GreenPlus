import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('theme controls live inside account settings and wrap at narrow widths',()=>{
 const css=read('packages/support-ui/theme.css');
 assert.doesNotMatch(css,/gp-theme-switcher|gp-theme-trigger/);
 assert.match(css,/\.gp-theme-options\s*\{[^}]*flex-wrap:\s*wrap/);
 for(const p of ['web-admin/frontend/settings/SettingsManagement.tsx','web-client/frontend/profile/components/ProfileMenuPage.tsx','web-shipper/src/frontend/profile/Profile.tsx']) assert.match(read(p),/<ThemeSettings \/>/);
 assert.match(read('packages/support-ui/ThemePreferences.tsx'),/return null;[\s\S]*export function ThemeSettings/);
});
test('public responsive E2E verifies no floating control and persisted theme',()=>{
 const e2e=read('tests/e2e/theme-preferences.spec.ts');
 assert.match(e2e,/\[390,768,1366\]/);
 assert.match(e2e,/data-gp-theme-control/);
 assert.match(e2e,/toHaveCount\(0\)/);
 assert.match(e2e,/greenplus.theme.v1/);
 assert.doesNotMatch(e2e,/force\s*:\s*true/);
});
