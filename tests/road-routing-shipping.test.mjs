import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { quoteRoutedShipping } from '../packages/location/shipping-fee.mjs';

const origin = { latitude: 10.8, longitude: 106.71 };
const destination = { latitude: 10.81, longitude: 106.72 };

test('shipping uses road meters for fee, free threshold and radius and fails closed on no route', async () => {
  let payload = { code: 'Ok', routes: [{ distance: 2600 }] };
  let requestUrl;
  const server = createServer((req, res) => {
    requestUrl = new URL(req.url, 'http://localhost');
    res.writeHead(payload.code === 'NoRoute' ? 400 : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(payload));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const endpoint = 'http://127.0.0.1:' + server.address().port + '/router';
    const config = { max_radius_km: 2.6, free_from: 50000, distance_factor: 3 };
    const quote = await quoteRoutedShipping(config, origin, destination, { endpoint, cartSubtotal: 49999 });
    assert.equal(quote.distance_kind, 'road_route');
    assert.equal(quote.distance_km, 2.6);
    assert.equal(quote.fee, 23000);
    assert.equal(requestUrl.pathname, '/router/route/v1/driving/106.710000,10.800000;106.720000,10.810000');
    assert.equal(requestUrl.searchParams.get('radiuses'), '100;100');
    assert.equal((await quoteRoutedShipping(config, origin, destination, { endpoint, cartSubtotal: 50000 })).fee, 0);
    payload.routes[0].distance = 2601;
    await assert.rejects(quoteRoutedShipping(config, origin, destination, { endpoint }), { status: 422 });
    payload = { code: 'NoRoute' };
    await assert.rejects(quoteRoutedShipping(config, origin, destination, { endpoint }), { status: 422 });
    payload = { code: 'Ok', routes: [{ distance: '2600' }] };
    await assert.rejects(quoteRoutedShipping(config, origin, destination, { endpoint }), { status: 503 });
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

test('invalid map coordinates and missing or insecure routing config fail without fetching', async () => {
  const fetcher = () => assert.fail('Invalid inputs must never contact the routing provider');
  await assert.rejects(quoteRoutedShipping(null, null, destination, { fetcher }), { status: 503 });
  await assert.rejects(quoteRoutedShipping(null, origin, { latitude: 91, longitude: 0 }, { fetcher }), { status: 422 });
  await assert.rejects(quoteRoutedShipping(null, origin, destination, { endpoint: '', fetcher }), { status: 503 });
  await assert.rejects(quoteRoutedShipping(null, origin, destination, { endpoint: 'http://routing.example', fetcher }), { status: 503 });
});
