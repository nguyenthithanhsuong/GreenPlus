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
      !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
    throw new RoadRoutingError('Tọa độ giao hàng không hợp lệ', 422);
  }
  return `${longitude.toFixed(6)},${latitude.toFixed(6)}`;
}

export async function roadDistanceMeters(origin, destination, {
  endpoint = process.env.GREENPLUS_ROAD_ROUTING_URL,
  fetcher = fetch,
  timeoutMs = 5_000,
} = {}) {
  if (!origin) throw new RoadRoutingError('Cửa hàng chưa cấu hình tọa độ giao hàng');
  const coordinates = [coordinate(origin), coordinate(destination)].join(';');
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
  url.searchParams.set('overview', 'false');
  url.searchParams.set('steps', 'false');
  url.searchParams.set('radiuses', '100;100');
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
  return meters;
}
