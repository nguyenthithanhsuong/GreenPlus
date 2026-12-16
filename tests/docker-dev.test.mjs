import test from 'node:test';
import assert from 'node:assert/strict';
import { dockerWebEnv, onlineDockerWebEnv, startupGuidance } from '../scripts/docker-dev.mjs';
import { ensureAI } from '../scripts/docker-ops.mjs';

const online = {
  GREENPLUS_DOCKER: 'false',
  NEXT_PUBLIC_SUPABASE_URL: 'https://greenplus.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
  GREENPLUS_TENANCY_DEMO: 'true',
  GREENPLUS_DOCKER_GATEWAY_URL: 'http://127.0.0.1:4100',
  GREENPLUS_DOCKER_GATEWAY_KEY: 'test-gateway-key',
};

test('Docker dev portals use Supabase Online and keep local Docker tenancy enabled', () => {
  const env = onlineDockerWebEnv(online);
  assert.equal(env.GREENPLUS_BACKEND, 'supabase-online');
  assert.equal(env.GREENPLUS_DOCKER, 'false');
  assert.equal(env.GREENPLUS_TENANCY_DEMO, 'true');
  assert.equal(env.GREENPLUS_DOCKER_GATEWAY_URL, online.GREENPLUS_DOCKER_GATEWAY_URL);
  assert.equal(env.GREENPLUS_DOCKER_GATEWAY_KEY, online.GREENPLUS_DOCKER_GATEWAY_KEY);
  assert.equal(env.GREENPLUS_AI_SERVICE_URL, 'http://127.0.0.1:8100');
});

test('Docker dev rejects explicit non-online providers and local Supabase URLs', () => {
  assert.throws(() => onlineDockerWebEnv({ ...online, GREENPLUS_DOCKER: 'true' }), /configuration is incomplete/);
  assert.throws(() => onlineDockerWebEnv({ ...online, GREENPLUS_BACKEND: 'docker-multitenant' }), /conflicts/);
  assert.throws(() => onlineDockerWebEnv({ ...online, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321' }), /HTTPS Supabase Online URL/);
});

test('Docker web environment keeps canonical mode and server credentials while scrubbing Supabase endpoints', () => {
  const env = dockerWebEnv({
    ...online,
    GREENPLUS_DOCKER: 'true',
    NEXT_PUBLIC_SUPABASE_URL: 'https://cloud.example',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'online-anon',
    SUPABASE_SERVICE_ROLE_KEY: 'online-service',
    AUTH_HANDOFF_SECRET: 'h'.repeat(64),
  }, {
    canonical: { CANONICAL_GATEWAY_KEY: 'c'.repeat(64) },
    identity: { CANONICAL_IDENTITY_KEY: 'd'.repeat(64) },
    storageKey: 'e'.repeat(64),
  });
  assert.equal(env.GREENPLUS_DOCKER, 'true');
  assert.equal(env.GreenPlus_Docker, 'true');
  assert.equal(env.GREENPLUS_BACKEND, 'docker-multitenant');
  assert.equal(env.GREENPLUS_CANONICAL_GATEWAY_KEY, 'c'.repeat(64));
  assert.equal(env.GREENPLUS_CANONICAL_IDENTITY_KEY, 'd'.repeat(64));
  assert.equal(env.GREENPLUS_STORAGE_HTTP_KEY, 'e'.repeat(64));
  assert.equal(env.NEXT_PUBLIC_SUPABASE_URL, '');
  assert.equal(env.NEXT_PUBLIC_SUPABASE_ANON_KEY, '');
  assert.equal(env.SUPABASE_SERVICE_ROLE_KEY, '');
  assert.equal(env.GREENPLUS_TENANCY_DEMO, 'false');
});

test('Docker web environment rejects missing credentials instead of allowing an Online fallback', () => {
  assert.throws(
    () => dockerWebEnv({ GREENPLUS_DOCKER: 'true', AUTH_HANDOFF_SECRET: 'h'.repeat(64) }, {}),
    /configuration is incomplete/,
  );
});

test('Docker dev requires complete Supabase Online credentials', () => {
  assert.throws(() => onlineDockerWebEnv({ ...online, SUPABASE_SERVICE_ROLE_KEY: '' }), /Configure the Supabase Online URL/);
});

test('startup guidance follows the selected backend and never tells Docker mode to configure Online', () => {
  assert.match(startupGuidance({ GREENPLUS_DOCKER: 'true' }).join(' '), /no Supabase fallback/i);
  assert.doesNotMatch(startupGuidance({ GREENPLUS_DOCKER: 'true' }).join(' '), /Configure Supabase Online/);
  assert.match(startupGuidance({ GREENPLUS_DOCKER: 'false' }).join(' '), /Configure Supabase Online/);
});

test('existing AI container is rebuilt when its service credentials are stale', () => {
  const environment = {
    GREENPLUS_AI_SERVICE_KEY: 's'.repeat(40),
    AI_LLM_URL: 'https://provider.example/v1/chat/completions',
    AI_LLM_KEY: 'provider-key',
    AI_LLM_MODEL: 'provider-model',
    GREENPLUS_AI_SOURCE_HASH: 'local-source-hash',
  };
  let rebuilt = 0;
  const runDocker = (args) => {
    if (args[0] === 'compose') return JSON.stringify({ Service: 'ai-assist', ID: 'abcdef123456' });
    if (args[0] === 'inspect') return JSON.stringify([{ Config: { Env: [
      `AI_LLM_URL=${environment.AI_LLM_URL}`,
      `AI_LLM_KEY=${environment.AI_LLM_KEY}`,
      `AI_LLM_MODEL=${environment.AI_LLM_MODEL}`,
    ], Labels: { 'com.greenplus.ai-source-hash': environment.GREENPLUS_AI_SOURCE_HASH } } }]);
    assert.fail(`Unexpected Docker command: ${args[0]}`);
  };
  const status = ensureAI({ runDocker, prepare: () => { rebuilt += 1; }, environment });
  assert.equal(status, 'updated');
  assert.equal(rebuilt, 1);
});

test('existing AI container is rebuilt when its source fingerprint is outdated', () => {
  const environment = {
    GREENPLUS_AI_SERVICE_KEY: 's'.repeat(40),
    AI_LLM_URL: 'https://provider.example/v1/chat/completions',
    AI_LLM_KEY: 'provider-key',
    AI_LLM_MODEL: 'provider-model',
    GREENPLUS_AI_SOURCE_HASH: 'new-source-hash',
  };
  const runDocker = (args) => {
    if (args[0] === 'compose') return JSON.stringify({ Service: 'ai-assist', ID: 'abcdef123456' });
    if (args[0] === 'inspect') return JSON.stringify([{ Config: { Env: [
      `AI_SERVICE_KEY=${environment.GREENPLUS_AI_SERVICE_KEY}`,
      `AI_LLM_URL=${environment.AI_LLM_URL}`,
      `AI_LLM_KEY=${environment.AI_LLM_KEY}`,
      `AI_LLM_MODEL=${environment.AI_LLM_MODEL}`,
    ], Labels: { 'com.greenplus.ai-source-hash': 'old-source-hash' } } }]);
    assert.fail(`Unexpected Docker command: ${args[0]}`);
  };
  let rebuilt = 0;
  const status = ensureAI({ runDocker, prepare: () => { rebuilt += 1; }, environment });
  assert.equal(status, 'updated');
  assert.equal(rebuilt, 1);
});

test('matching AI container configuration is reused without rebuilding', () => {
  const environment = {
    GREENPLUS_AI_SERVICE_KEY: 's'.repeat(40),
    AI_LLM_URL: 'https://provider.example/v1/chat/completions',
    AI_LLM_KEY: 'provider-key',
    AI_LLM_MODEL: 'provider-model',
    GREENPLUS_AI_SOURCE_HASH: 'local-source-hash',
  };
  const runDocker = (args) => {
    if (args[0] === 'compose') return JSON.stringify({ Service: 'ai-assist', ID: 'abcdef123456' });
    if (args[0] === 'inspect') return JSON.stringify([{ Config: { Env: [
      `AI_SERVICE_KEY=${environment.GREENPLUS_AI_SERVICE_KEY}`,
      `AI_LLM_URL=${environment.AI_LLM_URL}`,
      `AI_LLM_KEY=${environment.AI_LLM_KEY}`,
      `AI_LLM_MODEL=${environment.AI_LLM_MODEL}`,
    ], Labels: { 'com.greenplus.ai-source-hash': environment.GREENPLUS_AI_SOURCE_HASH } } }]);
    assert.fail(`Unexpected Docker command: ${args[0]}`);
  };
  const status = ensureAI({ runDocker, prepare: () => assert.fail('Unexpected AI rebuild'), environment });
  assert.equal(status, 'existing');
});
