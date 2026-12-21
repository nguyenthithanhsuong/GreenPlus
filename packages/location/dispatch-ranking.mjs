import { freshDeliveryPosition, maxVisibleAgeMs } from './delivery-fix.mjs';
import { distanceKm } from './shipping-fee.mjs';
import { roadTripMetrics } from './road-routing.mjs';

const usablePoint = point => !!point &&
  Number.isFinite(point.latitude) && Number.isFinite(point.longitude) &&
  !(point.latitude === 0 && point.longitude === 0) &&
  distanceKm(point, point) !== null;

function eligible(row, now) {
  return typeof row?.user_id === 'string' && row.available === true &&
    row.active_deliveries === 0 && freshDeliveryPosition(row.position, now) &&
    usablePoint(row.position);
}

/** Ranking is advisory: only route a bounded shortlist, then re-read tenant state. */
export async function rankDispatchCandidates(data, refresh, { route = roadTripMetrics, now = Date.now } = {}) {
  const pickup = data.pickup;
  if (!usablePoint(pickup)) return { status:'missing_pickup', routes:[] };
  const shortlist = data.items.filter(row => eligible(row, now()))
    .map(row => ({ id:row.user_id, position:row.position, approximate:distanceKm(row.position,pickup) }))
    .sort((a,b) => a.approximate-b.approximate || a.id.localeCompare(b.id));
  if (!shortlist.length) return { status:'no_fresh_available_shippers', routes:[] };
  const selected = shortlist.slice(0,6);
  const attempts = await Promise.allSettled(selected.map(async ({ id, position }) =>
    ({ id, ...await route(position,pickup), position })));
  // A routing request can take seconds. A revoked or newly assigned shipper
  // must not be returned even if the original GPS sample has not expired.
  const current = await refresh();
  if (!usablePoint(current.pickup) || current.pickup.latitude !== pickup.latitude ||
      current.pickup.longitude !== pickup.longitude) return { status:'pickup_changed', routes:[] };
  const checkedAt = now();
  const routes = attempts.flatMap(attempt => {
    if (attempt.status !== 'fulfilled') return [];
    const { id, meters, seconds, position } = attempt.value;
    if (!Number.isFinite(meters) || meters < 0 || !Number.isFinite(seconds) || seconds < 0 ||
        !freshDeliveryPosition(position, checkedAt) ||
        !current.items.some(row => row.user_id === id && eligible(row,checkedAt))) return [];
    return [{ id, meters, seconds,
      expiresAt: Math.min(Date.parse(position.captured_at),Date.parse(position.recorded_at))+maxVisibleAgeMs }];
  }).sort((a,b) => a.seconds-b.seconds || a.meters-b.meters || a.id.localeCompare(b.id));
  return { status:routes.length ? 'ready' : 'unavailable', routes,
    matched:shortlist.length, considered:selected.length };
}
