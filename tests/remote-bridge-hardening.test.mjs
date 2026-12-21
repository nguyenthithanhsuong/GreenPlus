import test from 'node:test';
import assert from 'node:assert/strict';
import { createRemoteBridge } from '../scripts/canonical-remote-bridge.mjs';

const bridgeToken = 'a'.repeat(64);
async function serve(fetcher, run) {
  const server = createRemoteBridge({ bridgeToken, fetcher });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}

test('bridge streams decoded content without stale representation or proxy headers', async () => {
  await serve(async (_url, options) => {
    assert.equal(options.headers.has('cf-access-client-secret'), false);
    assert.equal(options.headers.has('x-greenplus-bridge-token'), false);
    return new Response('decoded text', {headers: {'content-encoding':'gzip','content-length':'999','connection':'x-private','x-private':'hidden'}});
  }, async base => {
    const response = await fetch(base + '/gateway/v1/app/test', {headers:{'x-greenplus-bridge-token':bridgeToken,'cf-access-client-secret':'secret'}});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-encoding'), null);
    assert.equal(response.headers.get('x-private'), null);
    assert.equal(await response.text(), 'decoded text');
  });
});

test('bridge rejects unauthorized requests and hides upstream error details', async () => {
  await serve(async () => { throw Error('postgres://private:secret@internal'); }, async base => {
    assert.equal((await fetch(base + '/gateway/v1/app/test')).status, 401);
    const response = await fetch(base + '/gateway/v1/app/test', {headers:{'x-greenplus-bridge-token':bridgeToken}});
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {error:'Bridge upstream unavailable'});
    assert.equal((await fetch(base + '/gateway/v1/tenants/test')).status, 404);
  });
});
