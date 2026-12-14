import {
  geocodeAddress,
  LocationError,
  validCoordinates,
  validStreetAddress,
} from "../../../../packages/location/index.mjs";
import { distanceKm } from "../../../../packages/location/shipping-fee.mjs";
import {
  findProvinceByName,
  findWardInProvince,
  getPreMergerProvinceNames,
  normalizeViText,
  parseStructuredVietnameseAddress,
  stripAdminPrefix,
  type VnProvince,
  type VnWard,
} from "./vn-admin-units";

export type CustomerLocationPrecision = "exact" | "poi" | "ward";

export type CustomerGeocodeCandidate = {
  address: string;
  displayLabel: string;
  latitude: number;
  longitude: number;
  source: "photon" | "nominatim";
  precision: CustomerLocationPrecision;
  maxPinRadiusKm: number;
};

type NominatimRow = {
  lat?: string | number;
  lon?: string | number;
  display_name?: string;
  class?: string;
  type?: string;
  addresstype?: string;
  address?: {
    country_code?: string;
    road?: string;
    pedestrian?: string;
    residential?: string;
    footway?: string;
    path?: string;
    house_number?: string;
    suburb?: string;
    quarter?: string;
    neighbourhood?: string;
    village?: string;
    hamlet?: string;
    town?: string;
    city_district?: string;
    county?: string;
    state?: string;
    city?: string;
  };
};

const EXACT_PIN_RADIUS_KM = 3;
const WARD_PIN_RADIUS_KM = 15;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const customerCache = new Map<
  string,
  { data: CustomerGeocodeCandidate[]; expiry: number }
>();
const customerInflight = new Map<string, Promise<CustomerGeocodeCandidate[]>>();
let nextNominatimAt = 0;
let nominatimQueue: Promise<unknown> = Promise.resolve();

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function getNominatimOrigin(): URL | null {
  const raw =
    process.env.GREENPLUS_GEOCODER_FALLBACK_ORIGIN ??
    "https://nominatim.openstreetmap.org";
  if (raw === "off") return null;
  try {
    const url = new URL(raw);
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.protocol !== "https:" &&
        !(
          url.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(url.hostname)
        ))
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

async function throttledNominatimSearch(
  query: string,
  limit = 8,
): Promise<NominatimRow[]> {
  const origin = getNominatimOrigin();
  if (!origin) return [];

  const run = async (): Promise<NominatimRow[]> => {
    const wait = Math.max(0, nextNominatimAt - Date.now());
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    nextNominatimAt = Date.now() + 1100;

    const url = new URL("/search", origin);
    url.searchParams.set("q", query);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("countrycodes", "vn");
    url.searchParams.set("limit", String(limit));

    let res: Response;
    try {
      res = await fetch(url, {
        headers: {
          "User-Agent":
            "GreenPlus-Grocery-AddressLookup/1.0 (server-side; user-initiated)",
          Accept: "application/json",
          "Accept-Language": "vi,en;q=0.7",
        },
        signal: AbortSignal.timeout(9000),
        cache: "no-store",
      });
    } catch {
      throw new LocationError(
        "Dịch vụ bản đồ đang phản hồi chậm. Vui lòng bấm Định vị lại sau vài giây.",
        503,
      );
    }

    if (!res.ok) {
      if (res.status === 429) {
        throw new LocationError(
          "Dịch vụ bản đồ tạm bận. Vui lòng thử lại sau vài giây.",
          503,
        );
      }
      return [];
    }
    const json = (await res.json()) as unknown;
    return Array.isArray(json) ? (json as NominatimRow[]) : [];
  };

  const task = nominatimQueue.then(run, run);
  nominatimQueue = task.catch(() => {});
  return task;
}

/**
 * Strip hyper-local Vietnamese sub-clauses that OSM rarely indexes
 * (khu phố, tổ, ấp, thôn, hẻm, tầng, phòng, đối diện..., gần...).
 */
function stripHyperLocalClauses(detail: string): string {
  const segments = detail
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const cleaned = segments
    .map((seg) =>
      seg
        .replace(
          /\b(?:khu\s*ph[ốo]|kp\.?|t[ổo]\s*d[âa]n\s*ph[ốo]|t[ổo]|kh[óo]m|[ấa]p|th[ôo]n|x[óo]m|l[àa]ng|t[ầa]ng|l[ầa]u|ph[òo]ng|c[ăa]n\s*h[ộo]|block|t[òo]a)\s*[a-z0-9\p{L}\-./]*/giu,
          "",
        )
        .replace(
          /\b(?:đối\s*diện|doi\s*dien|gần|gan|cạnh|canh|bên\s*cạnh|sau\s*lưng|trước\s*cổng|ngay\s*cạnh|sát\s*bên|kế\s*bên)\b.*/giu,
          "",
        )
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((seg) => seg.length >= 3);

  return cleaned.join(", ").trim();
}

function looksLikeInformalLandmark(detail: string): boolean {
  return /\b(?:đối\s*diện|doi\s*dien|gần|gan|cạnh|canh|sau\s*lưng|khu\s*ph[ốo]|kp\.?|[ấa]p\s+|th[ôo]n\s+|t[ổo]\s*\d)/iu.test(
    detail,
  );
}

function isDetailedPoiOrStreet(row: NominatimRow): boolean {
  const a = row.address ?? {};
  const street = a.road || a.pedestrian || a.residential || a.footway || a.path;
  if (street || a.house_number) return true;
  const allowedClasses = new Set([
    "building",
    "amenity",
    "shop",
    "office",
    "tourism",
    "leisure",
    "healthcare",
    "craft",
    "landuse",
    "place",
  ]);
  const allowedTypes = new Set([
    "house",
    "building",
    "dormitory",
    "university",
    "college",
    "school",
    "hospital",
    "clinic",
    "residential",
    "apartments",
    "commercial",
    "retail",
    "shop",
    "office",
    "supermarket",
    "marketplace",
    "hotel",
    "hostel",
    "industrial",
    "quarter",
    "neighbourhood",
    "suburb",
    "hamlet",
    "village",
  ]);
  return Boolean(
    (row.type && allowedTypes.has(row.type)) ||
      (row.class &&
        allowedClasses.has(row.class) &&
        row.addresstype !== "city" &&
        row.addresstype !== "state"),
  );
}

function isWardLevelOrBetter(row: NominatimRow): boolean {
  const addrType = String(row.addresstype ?? "").toLowerCase();
  const rowType = String(row.type ?? "").toLowerCase();
  // Never accept a bare country, province/state, or large city centroid!
  if (
    ["country", "state", "province", "region", "city"].includes(addrType) &&
    !row.address?.suburb &&
    !row.address?.village &&
    !row.address?.quarter &&
    !row.address?.hamlet &&
    !row.address?.town
  ) {
    return false;
  }
  if (["country", "state"].includes(rowType)) return false;
  return true;
}

function rowMatchesExpectedProvince(
  row: NominatimRow,
  allowedProvinceNames: string[],
): boolean {
  const haystack = normalizeViText(
    [
      row.display_name ?? "",
      row.address?.state ?? "",
      row.address?.city ?? "",
      row.address?.county ?? "",
    ].join(" "),
  );
  return allowedProvinceNames.some((provName) => {
    const short = normalizeViText(stripAdminPrefix(provName));
    return short.length >= 3 && haystack.includes(short);
  });
}

function parseRowsToCandidates(
  rows: NominatimRow[],
  originalAddress: string,
  precision: CustomerLocationPrecision,
  filterFn: (row: NominatimRow) => boolean,
  allowedProvinces?: string[],
): CustomerGeocodeCandidate[] {
  const seen = new Set<string>();
  const out: CustomerGeocodeCandidate[] = [];

  for (const row of rows) {
    const lat = Number(row.lat);
    const lng = Number(row.lon);
    const country = String(row.address?.country_code ?? "").toLowerCase();
    if (!validCoordinates(lat, lng) || country !== "vn") continue;
    if (!filterFn(row)) continue;
    if (
      allowedProvinces &&
      allowedProvinces.length > 0 &&
      !rowMatchesExpectedProvince(row, allowedProvinces)
    ) {
      continue;
    }

    const dedupeKey = `${lat.toFixed(4)}:${lng.toFixed(4)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    out.push({
      address: originalAddress.slice(0, 255),
      displayLabel: normalizeWhitespace(
        row.display_name ?? originalAddress,
      ).slice(0, 255),
      latitude: lat,
      longitude: lng,
      source: "nominatim",
      precision,
      maxPinRadiusKm:
        precision === "ward" ? WARD_PIN_RADIUS_KM : EXACT_PIN_RADIUS_KM,
    });
  }
  return out;
}

function resolveStructuredHints(
  address: string,
  opts?: { province?: string | null; ward?: string | null },
): { province: VnProvince | null; ward: VnWard | null; detail: string } {
  const parsed = parseStructuredVietnameseAddress(address);
  const province = findProvinceByName(opts?.province) ?? parsed.province;
  const ward =
    (province ? findWardInProvince(province, opts?.ward) : null) ?? parsed.ward;
  return {
    province,
    ward,
    detail: parsed.detail,
  };
}

async function performCustomerLookup(
  address: string,
  opts?: { province?: string | null; ward?: string | null },
): Promise<CustomerGeocodeCandidate[]> {
  const { province, ward, detail } = resolveStructuredHints(address, opts);
  const allowedProvinces = province
    ? getPreMergerProvinceNames(province.name)
    : undefined;
  const cleanedDetail = stripHyperLocalClauses(detail || address);
  const hasFormalAddressDetail =
    cleanedDetail.length >= 4 && !looksLikeInformalLandmark(detail);

  // Tier 1: Exact street/building lookup via shared packages/location (untouched)
  // Skip when the detail is clearly an informal rural landmark so we don't waste 3-5s on empty Photon+Nominatim retries.
  if (hasFormalAddressDetail || !province || !ward) {
    try {
      const exact = await geocodeAddress(address);
      if (exact.length > 0) {
        const mapped: CustomerGeocodeCandidate[] = exact.map((item) => ({
          address: address.slice(0, 255),
          displayLabel: item.address,
          latitude: item.latitude,
          longitude: item.longitude,
          source: item.source === "nominatim" ? "nominatim" : "photon",
          precision: "exact",
          maxPinRadiusKm: EXACT_PIN_RADIUS_KM,
        }));
        if (allowedProvinces && allowedProvinces.length > 0) {
          const filtered = mapped.filter((m) =>
            allowedProvinces.some((p) =>
              normalizeViText(m.displayLabel).includes(
                normalizeViText(stripAdminPrefix(p)),
              ),
            ),
          );
          if (filtered.length > 0) return filtered;
        } else {
          return mapped;
        }
      }
    } catch (err) {
      if (
        err instanceof LocationError &&
        err.status !== 422 &&
        err.status !== 503
      ) {
        throw err;
      }
    }
  }

  // Tier 2: Single fast Nominatim POI / landmark lookup (e.g. "Ký túc xá Cỏ May, Thành phố Hồ Chí Minh")
  if (cleanedDetail.length >= 5 && province) {
    try {
      const poiRows = await throttledNominatimSearch(
        `${cleanedDetail}, ${province.name}, Việt Nam`,
        6,
      );
      const poiMatches = parseRowsToCandidates(
        poiRows,
        address,
        "poi",
        isDetailedPoiOrStreet,
        allowedProvinces,
      );
      if (poiMatches.length > 0) return poiMatches;
    } catch (err) {
      if (!(err instanceof LocationError && err.status === 503)) {
        throw err;
      }
      // If POI search timed out transiently, still attempt Tier 3 Ward fallback
    }
  }

  // Tier 3: Single fast Ward/Commune lookup filtered by 2025 ↔ pre-2025 constituent provinces!
  // Strictly requires BOTH a valid 2025 Ward & Province — bare "TP HCM" / "Vĩnh Long" stays rejected!
  if (province && ward && allowedProvinces) {
    const wardRows = await throttledNominatimSearch(
      `${ward.name}, Việt Nam`,
      12,
    );
    const wardMatches = parseRowsToCandidates(
      wardRows,
      address,
      "ward",
      isWardLevelOrBetter,
      allowedProvinces,
    );
    if (wardMatches.length > 0) return wardMatches;

    // Fallback when OSM omits "Xã"/"Phường" prefix or uses older provincial hierarchy
    const shortWard = stripAdminPrefix(ward.name);
    if (shortWard.length >= 3) {
      const shortRows = await throttledNominatimSearch(
        `${shortWard}, ${allowedProvinces[0]}, Việt Nam`,
        8,
      );
      const shortMatches = parseRowsToCandidates(
        shortRows,
        address,
        "ward",
        isWardLevelOrBetter,
        allowedProvinces,
      );
      if (shortMatches.length > 0) return shortMatches;

      if (allowedProvinces.length > 1) {
        const mergedRows = await throttledNominatimSearch(
          `${shortWard}, Việt Nam`,
          12,
        );
        const mergedMatches = parseRowsToCandidates(
          mergedRows,
          address,
          "ward",
          isWardLevelOrBetter,
          allowedProvinces,
        );
        if (mergedMatches.length > 0) return mergedMatches;
      }
    }
  }

  throw new LocationError(
    "Không tìm thấy vị trí phù hợp tại Việt Nam. Hãy chọn đúng Tỉnh/Thành phố, Phường/Xã và bổ sung địa chỉ chi tiết.",
    422,
  );
}

/**
 * Customer-only Vietnam 2025 geocoder.
 * Keeps packages/location/index.mjs untouched for web-admin & web-shipper.
 */
export async function geocodeCustomerAddress(
  rawAddress: string,
  opts?: { province?: string | null; ward?: string | null },
): Promise<CustomerGeocodeCandidate[]> {
  const address = normalizeWhitespace(rawAddress ?? "");
  if (!validStreetAddress(address)) {
    throw new LocationError(
      "Vui lòng nhập đầy đủ địa chỉ chi tiết, Phường/Xã và Tỉnh/Thành phố (12–255 ký tự).",
      422,
    );
  }

  const cacheKey = `${address.toLocaleLowerCase("vi")}|${(opts?.province ?? "").toLocaleLowerCase("vi")}|${(opts?.ward ?? "").toLocaleLowerCase("vi")}`;
  const cached = customerCache.get(cacheKey);
  if (cached && cached.expiry > Date.now()) {
    return cached.data;
  }
  const existing = customerInflight.get(cacheKey);
  if (existing) return existing;

  const promise = performCustomerLookup(address, opts)
    .then((data) => {
      if (customerCache.size >= 300) customerCache.clear();
      customerCache.set(cacheKey, {
        data,
        expiry: Date.now() + CACHE_TTL_MS,
      });
      return data;
    })
    .finally(() => {
      customerInflight.delete(cacheKey);
    });

  customerInflight.set(cacheKey, promise);
  return promise;
}

/**
 * Server-authoritative validation when saving a customer address with an optional
 * user-refined map pin or GPS coordinate.
 * Anti-spoofing: the submitted pin MUST stay within the allowed radius of a
 * server-verified anchor for the address/ward.
 */
export async function resolveCustomerAddressForSave(
  rawAddress: string,
  pin: { latitude: number; longitude: number },
  opts?: { province?: string | null; ward?: string | null },
): Promise<{
  address: string;
  latitude: number;
  longitude: number;
  precision: CustomerLocationPrecision;
}> {
  const address = normalizeWhitespace(rawAddress ?? "");
  if (!validStreetAddress(address)) {
    throw new LocationError(
      "Địa chỉ giao hàng phải có từ 12 đến 255 ký tự, gồm địa chỉ chi tiết, Phường/Xã và Tỉnh/Thành phố.",
      422,
    );
  }
  if (!validCoordinates(pin.latitude, pin.longitude)) {
    throw new LocationError(
      "Tọa độ điểm ghim không nằm trong lãnh thổ Việt Nam. Vui lòng định vị lại.",
      422,
    );
  }

  const candidates = await geocodeCustomerAddress(address, opts);

  // 1. Exact candidate match
  const exactMatch = candidates.find(
    (c) =>
      Math.abs(c.latitude - pin.latitude) < 0.0001 &&
      Math.abs(c.longitude - pin.longitude) < 0.0001,
  );
  if (exactMatch) {
    return {
      address,
      latitude: exactMatch.latitude,
      longitude: exactMatch.longitude,
      precision: exactMatch.precision,
    };
  }

  // 2. Map-pin / GPS refinement within server-verified boundary around candidate anchor
  let closest: { candidate: CustomerGeocodeCandidate; km: number } | null = null;
  for (const candidate of candidates) {
    const km = distanceKm(
      { latitude: candidate.latitude, longitude: candidate.longitude },
      { latitude: pin.latitude, longitude: pin.longitude },
      1,
    );
    if (km !== null && (!closest || km < closest.km)) {
      closest = { candidate, km };
    }
  }

  if (closest && closest.km <= closest.candidate.maxPinRadiusKm) {
    return {
      address,
      latitude: Number(pin.latitude.toFixed(6)),
      longitude: Number(pin.longitude.toFixed(6)),
      precision: closest.candidate.precision,
    };
  }

  const limitKm = closest?.candidate.maxPinRadiusKm ?? WARD_PIN_RADIUS_KM;
  throw new LocationError(
    `Điểm ghim trên bản đồ đang lệch quá xa (${closest ? `${closest.km.toFixed(1)} km` : `> ${limitKm} km`}) so với khu vực địa chỉ đã chọn. Hãy kéo ghim lại đúng khu vực nhận hàng.`,
    422,
  );
}

/**
 * Fallback resolver for customer profile addresses when no deliveryAddressId is passed.
 */
export async function resolveCustomerAddressFallback(
  rawAddress: string,
): Promise<{ address: string; latitude: number; longitude: number }> {
  const candidates = await geocodeCustomerAddress(rawAddress);
  const best = candidates[0];
  return {
    address: best.address,
    latitude: best.latitude,
    longitude: best.longitude,
  };
}
