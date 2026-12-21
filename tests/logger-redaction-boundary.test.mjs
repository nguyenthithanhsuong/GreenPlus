import test from 'node:test';
import assert from 'node:assert/strict';
import { BetterStackLogger } from '../packages/supabase-shared/src/logger.ts';

test('telemetry redacts a credential spanning the previous truncation boundary', async () => {
  const oldFetch = globalThis.fetch;
  let payload;
  try {
    globalThis.fetch = async (_url, options) => {
      payload = JSON.parse(options.body);
      return new Response(null, {status: 204});
    };
    const logger = new BetterStackLogger('local-test-token', 'https://logs.example.invalid');
    const credential = 'gpv1.' + 'a'.repeat(80) + '.' + 'b'.repeat(80);
    await logger.send({level:'error',message:'Test event',context:{detail:'x'.repeat(476)+' '+credential,email:'user@example.invalid'}});
    assert.equal(payload.context.email, '[REDACTED]');
    assert.match(payload.context.detail, /\[SESSION\]/);
    assert.doesNotMatch(payload.context.detail, /gpv1\./);
    assert.ok(payload.context.detail.length <= 500);
  } finally {
    globalThis.fetch = oldFetch;
  }
});
