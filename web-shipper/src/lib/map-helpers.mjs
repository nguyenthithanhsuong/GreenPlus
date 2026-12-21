/** Transport-neutral helpers, testable with Node without map or browser. */
export function validPoint(value) {
  if (!value || typeof value !== 'object' || typeof value.lat !== 'number' || typeof value.lng !== 'number') return false;
  return Number.isFinite(value.lat) && Number.isFinite(value.lng) && Math.abs(value.lat) <= 90 && Math.abs(value.lng) <= 180 && !(value.lat === 0 && value.lng === 0);
}
/** DB numeric columns may be serialized as strings. Missing coordinates are never guessed. */
export function databasePoint(latitude, longitude) {
  if (latitude == null || longitude == null || latitude === '' || longitude === '') return null;
  const point = {lat: Number(latitude), lng: Number(longitude)};
  return validPoint(point) ? point : null;
}

/** Opens an external navigational app only after the user clicks. No Google API key. */
export function googleMapsNavigationUrl(destination, origin = null, options = {}) {
  if (!validPoint(destination)) return null;
  const travelMode = options.travelMode ?? 'driving';
  if (!['driving', 'two-wheeler'].includes(travelMode)) return null;
  const url = new URL('https://www.google.com/maps/dir/');
  url.searchParams.set('api', '1');
  url.searchParams.set('destination', `${destination.lat},${destination.lng}`);
  if (validPoint(origin)) url.searchParams.set('origin', `${origin.lat},${origin.lng}`);
  url.searchParams.set('travelmode', travelMode);
  if (options.navigate !== false) url.searchParams.set('dir_action', 'navigate');
  return url.toString();
}

/** No delivery action is suggested for completed or unknown states. */
export function deliveryNavigationTarget(status) {
  if (status === 'assigned') return 'pickup';
  if (status === 'picked_up' || status === 'delivering') return 'dropoff';
  return null;
}

export function haversineKm(a, b) {
  if (!validPoint(a) || !validPoint(b)) return null;
  const r = Math.PI / 180;
  const dLat = (b.lat-a.lat)*r, dLon = (b.lng-a.lng)*r;
  const q = Math.sin(dLat/2)**2 + Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dLon/2)**2;
  return 6371*2*Math.atan2(Math.sqrt(q),Math.sqrt(Math.max(0,1-q)));
}
export function convertOsrmResponse(raw) {
  const route = raw?.routes?.[0];
  const pts = route?.geometry?.coordinates;
  if (raw?.code !== 'Ok' || !Array.isArray(pts) || pts.length < 2 || pts.length > 25000 ||
      !Number.isFinite(route.distance) || !Number.isFinite(route.duration) || route.distance < 0 || route.duration < 0) return null;
  const points = pts.map(p => Array.isArray(p) && p.length >= 2 ? {lat:p[1],lng:p[0]} : null);
  if (points.some(p => !validPoint(p))) return null;
  return {points, distanceMeters:route.distance, durationSeconds:route.duration};
}

function pickupResult(store, conflict) {
  const pickup = databasePoint(store?.latitude, store?.longitude);
  if (!pickup) return { pickup: null, warning: 'Cửa hàng chưa có tọa độ hợp lệ. Hãy xác minh lại trong Admin.' };
  if (conflict) return {
    pickup: null,
    warning: 'Tọa độ cửa hàng đang trùng với cửa hàng khác có địa chỉ khác. Không dùng điểm này để tính đường. Hãy sửa tọa độ trong Admin.',
  };
  return {pickup, warning: null};
}

/** Avoid advertising a store location as verified if another, differently-addressed store has exactly the same coordinates. */
export function checkedStorePickup(store, otherStoresAtPoint = []) {
  const normalizedAddress = row => [row?.address, row?.ward, row?.district, row?.city]
    .filter(Boolean).join(', ').trim().toLocaleLowerCase('vi').replace(/\s+/g, ' ');
  const ownAddress = normalizedAddress(store);
  const conflict = otherStoresAtPoint.some(other => other.store_id !== store.store_id &&
    normalizedAddress(other) !== ownAddress);
  return pickupResult(store, conflict);
}

export function checkedStorePickupConflict(store, conflict) {
  return pickupResult(store, conflict);
}
