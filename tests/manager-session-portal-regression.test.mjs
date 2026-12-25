import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('Manager and Employee sessions are registered and verified in manager scope', () => {
  const facade = read('web-admin/backend/modules/admin-auth/facades/auth.facade.ts');
  const service = read('web-admin/backend/modules/auth/auth.service.ts');
  assert.match(facade, /normalizedRole === "manager" \|\| normalizedRole === "employee" \? "manager"/);
  assert.match(service, /normalizedRole === "manager" \|\| normalizedRole === "employee" \? "manager"/);
  assert.match(facade, /registerSession\(supabaseServer, session\.access_token!, user\.user_id, sessionPortal, 28800\)/);
  assert.match(service, /sessionIsActive\(supabaseServer,accessToken,identity\.id,portal\)/);
});

test('Supabase migration permits manager-scoped session rows', () => {
  const migration = read('supabase/migrations/0035_manager_sessions.sql');
  assert.match(migration, /DROP CONSTRAINT IF EXISTS gp_sessions_portal_check/);
  assert.match(migration, /CHECK \(portal IN \('admin', 'manager', 'client', 'shipper'\)\)/);
});
