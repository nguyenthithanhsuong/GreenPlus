export class RoadRoutingError extends Error {
  constructor(message, status = 503) {
    super(message);
    this.name = 'RoadRoutingError';
    this.status = status;
  }
}

function coordinate(point) {
  const { latitude, longitude } = point ?? {};
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) || Math.abs(longitude) > 180 || (latitude === 0 && longitude === 0)) {
    throw new RoadRoutingError('Tọa độ giao hàng không hợp lệ', 422);
  }
  return `${longitude.toFixed(6)},${latitude.toFixed(6)}`;
}

async function requestRoadRoute(points, geometry, {
  endpoint = process.env.GREENPLUS_ROAD_ROUTING_URL,
  fetcher = fetch,
  timeoutMs = 5_000,
} = {}) {
  if (points.length < 2 || points.length > 12) throw new RoadRoutingError('Số điểm định tuyến không hợp lệ', 422);
  const coordinates = points.map(coordinate).join(';');
  let url;
  try {
    url = new URL(endpoint);
    const localHttp = url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if ((!localHttp && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) {
      throw new Error('Invalid routing endpoint');
    }
  } catch {
    throw new RoadRoutingError('Dịch vụ định tuyến giao hàng chưa được cấu hình');
  }

  url.pathname = `${url.pathname.replace(/\/$/, '')}/route/v1/driving/${coordinates}`;
  url.searchParams.set('overview', geometry ? 'full' : 'false');
  if (geometry) url.searchParams.set('geometries', 'geojson');
  url.searchParams.set('steps', 'false');
  url.searchParams.set('radiuses', points.map(() => '100').join(';'));
  let response;
  let payload;
  try {
    response = await fetcher(url, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
      cache: 'no-store',
      headers: { accept: 'application/json' },
    });
    if (response.status !== 200 && response.status !== 400) throw new Error('Routing response unavailable');
    payload = await response.json();
  } catch {
    throw new RoadRoutingError('Dịch vụ định tuyến giao hàng tạm thời không khả dụng');
  }

  if (payload?.code === 'NoRoute' || payload?.code === 'NoSegment') {
    throw new RoadRoutingError('Không tìm thấy đường giao hàng tới địa chỉ này', 422);
  }
  const meters = payload?.routes?.[0]?.distance;
  if (!response.ok || payload?.code !== 'Ok' || !Number.isFinite(meters) || meters < 0) {
    throw new RoadRoutingError('Dữ liệu định tuyến giao hàng không hợp lệ');
  }
  return payload.routes[0];
}

export async function roadDistanceMeters(origin, destination, options) {
  if (!origin) throw new RoadRoutingError('Cửa hàng chưa cấu hình tọa độ giao hàng');
  return (await requestRoadRoute([origin, destination], false, options)).distance;
}

export async function roadTripMetrics(origin, destination, options) {
  const { distance, duration } = await requestRoadRoute([origin, destination], false, options);
  if (!Number.isFinite(duration) || duration < 0) throw new RoadRoutingError('Thời gian định tuyến không hợp lệ');
  return { meters: distance, seconds: duration };
}

export async function roadRoute(points, options) {
  const { distance, duration, geometry } = await requestRoadRoute(points, true, options);
  const coordinates = geometry?.coordinates;
  if (!Number.isFinite(duration) || duration < 0 || geometry?.type !== 'LineString'
    || !Array.isArray(coordinates) || coordinates.length < 2 || coordinates.length > 15_000
    || coordinates.some(point => !Array.isArray(point) || point.length !== 2
      || !Number.isFinite(point[0]) || Math.abs(point[0]) > 180
      || !Number.isFinite(point[1]) || Math.abs(point[1]) > 90)) {
    throw new RoadRoutingError('Hình học tuyến đường không hợp lệ');
  }
  return {
    meters: distance, seconds: duration,
    points: coordinates.map(([lng, lat]) => ({ lat, lng })),
  };
}
