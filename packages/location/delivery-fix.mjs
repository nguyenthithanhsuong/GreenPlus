export const maxFixAgeMs = 30_000;
export const maxVisibleAgeMs = 45_000;

export function validDeliveryFix(fix, now = Date.now()) {
  const captured = typeof fix?.capturedAt === 'string' ? Date.parse(fix.capturedAt) : NaN;
  return Number.isFinite(fix?.latitude) && Math.abs(fix.latitude) <= 90
    && Number.isFinite(fix.longitude) && Math.abs(fix.longitude) <= 180
    && !(fix.latitude === 0 && fix.longitude === 0)
    && Number.isFinite(fix.accuracy) && fix.accuracy > 0 && fix.accuracy <= 100
    && Number.isFinite(captured) && captured >= now - maxFixAgeMs && captured <= now + 5000;
}

export function freshDeliveryPosition(row, now = Date.now()) {
  const captured = typeof row?.captured_at === 'string' ? Date.parse(row.captured_at) : NaN;
  const recorded = typeof row?.recorded_at === 'string' ? Date.parse(row.recorded_at) : NaN;
  return Number.isFinite(recorded) && recorded > now - maxVisibleAgeMs && recorded <= now + 5000
    && Number.isFinite(captured) && captured > now - maxVisibleAgeMs
    && validDeliveryFix({
      latitude: row.latitude, longitude: row.longitude, accuracy: row.accuracy_m, capturedAt: row.captured_at,
    }, Math.min(now, recorded));
}
