import test from 'node:test';
import assert from 'node:assert/strict';
import { validDeliveryFix, freshDeliveryPosition } from '../packages/location/delivery-fix.mjs';
import { roadRoute } from '../packages/location/road-routing.mjs';

test('device samples and display visibility enforce time, accuracy and coordinate bounds', () => {
  const now = Date.parse('2026-12-20T08:00:30Z');
  const fix = { latitude: 10.77, longitude: 106.69, accuracy: 24, capturedAt: '2026-12-20T08:00:15Z' };
  assert.equal(validDeliveryFix(fix, now), true);
  for (const invalid of [
    { latitude: null }, { longitude: '106.69' }, { latitude: 106.69 },
    { accuracy: 100.1 }, { accuracy: 0 }, { capturedAt: '2026-12-20T08:00:36Z' },
    { capturedAt: '2026-12-20T07:59:59Z' },
  ]) assert.equal(validDeliveryFix({ ...fix, ...invalid }, now), false);
  const row = { latitude: fix.latitude, longitude: fix.longitude, accuracy_m: fix.accuracy,
    captured_at: fix.capturedAt, recorded_at: '2026-12-20T08:00:23Z' };
  assert.equal(freshDeliveryPosition(row, now), true);
  assert.equal(freshDeliveryPosition(row, now + 30_000), false);
  assert.equal(freshDeliveryPosition({ ...row, captured_at: null }, now), false);
});

test('road geometry uses server endpoint with longitude first and preserves ordered stops', async () => {
  const stops = [{ latitude: 10, longitude: 106 }, { latitude: 10.1, longitude: 106.1 }, { latitude: 10.2, longitude: 106.2 }];
  const route = await roadRoute(stops, {
    endpoint: 'https://roads.example.test',
    fetcher: async url => {
      assert.equal(url.pathname, '/route/v1/driving/106.000000,10.000000;106.100000,10.100000;106.200000,10.200000');
      assert.equal(url.searchParams.get('geometries'), 'geojson');
      return Response.json({ code: 'Ok', routes: [{ distance: 8000, duration: 1100,
        geometry: { type: 'LineString', coordinates: [[106, 10], [106.2, 10.2]] } }] });
    },
  });
  assert.deepEqual(route, { meters: 8000, seconds: 1100, points: [{ lat: 10, lng: 106 }, { lat: 10.2, lng: 106.2 }] });
  await assert.rejects(roadRoute(stops, {
    endpoint: 'https://roads.example.test', fetcher: async () => Response.json({ code: 'NoSegment' }, { status: 400 }),
  }), { status: 422 });
});
