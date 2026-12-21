import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
test('Docker command timeouts distinguish slow startup from missing executable', () => {
  const source = read('../scripts/three-tier-docker.mjs');
  assert.match(source, /isStartup \? 900000/);
  assert.match(source, /r\.error\.code === 'ETIMEDOUT'/);
  assert.match(source, /r\.error\.code === 'ENOENT'/);
  assert.doesNotMatch(source, /Docker unavailable:/);
});
test('source status uses the selected backend and the legacy preference requires an enabled Online lab', () => {
  const api = read('../web-admin/src/app/api/settings/storage-mode/route.ts');
  const status = api.slice(api.indexOf('export async function GET'), api.indexOf('export async function POST'));
  assert.match(status, /authorized\(request\)/);
  assert.match(status, /provider = selectBackend\(\)/);
  assert.match(status, /ready = await databaseReady\(\)/);
  assert.match(status, /status: ready \? 200 : 503/);
  assert.doesNotMatch(status, /cookies|dockerGatewayReadiness|process\.env/);
  assert.match(api, /GREENPLUS_TENANCY_DEMO !== "true" \|\| selectBackend\(\) !== "supabase-online"/);
  assert.match(api, /httpOnly: true/);
  assert.match(api, /sameSite: "strict"/);
  assert.match(api, /scope: "admin-sandbox-only"/);
  assert.match(api, /origin !== new URL\(request.url\).origin/);
});
test('Admin data sources shows verified provider status and supports refresh', () => {
  const ui = read('../web-admin/frontend/settings/StorageModeSetting.tsx');
  assert.match(ui, /Supabase Online/);
  assert.match(ui, /Canonical Docker Multi-tenancy/);
  assert.match(ui, /role="status"/);
  assert.match(ui, /useState<BackendStatus \| null>\(null\)/);
  assert.doesNotMatch(ui, /role="switch"|method: "POST"|window\.location\.reload/);
  assert.match(read('../web-admin/src/app/system/data-sources/page.tsx'), /<StorageModeSetting \/>/);
  assert.doesNotMatch(read('../web-admin/frontend/settings/SettingsManagement.tsx'), /<StorageModeSetting \/>/);
});
