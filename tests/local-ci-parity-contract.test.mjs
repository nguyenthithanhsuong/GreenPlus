import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const source = readFileSync(new URL('scripts/testing/local-ci-parity.ps1', root), 'utf8');
const workflow = readFileSync(new URL('.github/workflows/ci.yml', root), 'utf8');

test('Windows local CI runner includes the same web quality and production browser gates', () => {
  for (const match of [
    'npm ci', 'ESLint', 'TypeScript typecheck', 'Production Next.js build',
    'playwright.ci.config.mts', 'test:e2e', 'GREENPLUS_E2E_APP',
    'NEXT_PUBLIC_SUPABASE_URL', 'AUTH_HANDOFF_SECRET', 'CI',
    'tests/ci-pipeline.test.mjs', 'tests/ci-migration-safety.test.mjs',
    'scripts/ci/dependency-audit.mjs', 'tests/integration',
  ]) assert.ok(source.includes(match), `local runner missing ${match}`);
  assert.match(workflow, /name:\s*Cross-app browser E2E/);
  assert.match(workflow, /name:\s*Typecheck/);
  assert.match(source, /\[ValidateSet\('Quick', 'Web', 'Full'\)\]/);
  assert.match(source, /report\.json/);
  assert.match(source, /report\.md/);
});

test('runner does not reset databases, push images or falsely mark skipped checks passed', () => {
  assert.doesNotMatch(source, /\bdb push\b|migration repair|docker volume prune|docker compose down|docker push|supabase db reset/);
  assert.match(source, /remote_writes_performed=\$false/);
  assert.match(source, /status='SKIPPED'/);
  assert.match(source, /if \(\$failCount -gt 0\) \{ 'FAIL' \} elseif \(\$skipCount -gt 0\) \{ 'PARTIAL' \}/);
  assert.match(source, /if \(\$failed -gt 0\) \{ exit 1 \}/);
});
