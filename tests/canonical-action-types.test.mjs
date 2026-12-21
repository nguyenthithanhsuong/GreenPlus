import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUSINESS_OPS } from '../docker/three-tier/canonical/business.mjs';

const read = file => readFileSync(new URL('../packages/supabase-shared/src/' + file, import.meta.url), 'utf8');

test('canonical business action declaration covers every gateway business action', () => {
  const declaration = read('canonical-client.d.mts');
  const union = declaration.match(/createCanonicalBusinessClient\([^\n]+?\):\(action:([^,]+),payload:unknown\)/)?.[1];
  assert.ok(union, 'Missing canonical business action union');
  const actions = [...union.matchAll(/'([^']+)'/g)].map(match => match[1]);
  assert.deepEqual(actions.sort(), Object.keys(BUSINESS_OPS).sort());
});

test('canonical request uses the business client return type, not a duplicate action list', () => {
  assert.match(read('canonical-request.d.mts'), /import type \{ createCanonicalBusinessClient \} from '\.\/canonical-client\.mjs'/);
  assert.match(read('canonical-request.d.mts'), /ReturnType<typeof createCanonicalBusinessClient>/);
});
