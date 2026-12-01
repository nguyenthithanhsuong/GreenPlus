import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertDevAllFiles, updateSteps } from '../scripts/dev-with-docker.mjs';

const root = resolve(import.meta.dirname, '..');
test('all update dependencies from split migration patches are present', () => {
  assert.ok(assertDevAllFiles() >= 40);
  for (const step of updateSteps()) assert.ok(existsSync(resolve(root, step.script)), `missing preflight ${step.script}`);
});

test('complete migration dependencies are pinned and do not run Supabase db push in update', () => {
  const steps = updateSteps().map(x => `${x.script} ${x.args.join(' ')}`);
  assert.match(steps[0], /dev-supabase-compatibility/);
  assert.equal(steps.filter(x => /db push|supabase db reset|down -v/.test(x)).length, 0);
});
