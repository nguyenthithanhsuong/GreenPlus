export type SavedAddress = {
  id: string;
  label: string;
  address: string;
  latitude: number;
  longitude: number;
  is_default: boolean;
  created_at?: string;
};

export type VnWardOption = {
  code: number;
  name: string;
};

export type VnProvinceOption = {
  code: number;
  name: string;
  wards: VnWardOption[];
};

export type AddressPrecision = "exact" | "poi" | "ward";

export type LocationCandidate = {
  address: string;
  displayLabel?: string;
  latitude: number;
  longitude: number;
  source?: string;
  precision?: AddressPrecision;
  maxPinRadiusKm?: number;
};

export function normalizeSearchText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripAdminPrefix(input: string): string {
  return input
    .replace(
      /^(?:thành phố|tp\.?|tỉnh|phường|p\.?|xã|thị trấn|tt\.?|đặc khu)\s+/i,
      "",
    )
    .trim();
}

export function parseSavedAddressToParts(
  fullAddress: string,
  provinces: VnProvinceOption[],
): {
  provinceName: string;
  wardName: string;
  detail: string;
} {
  const parts = fullAddress
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 0 || provinces.length === 0) {
    return { provinceName: "", wardName: "", detail: fullAddress.trim() };
  }

  const working = [...parts];
  if (
    working.length > 1 &&
    /^(?:vi[eệ]t\s*nam|vn)$/i.test(working[working.length - 1])
  ) {
    working.pop();
  }

  let matchedProvince: VnProvinceOption | null = null;
  let provinceIdx = -1;
  for (let i = working.length - 1; i >= Math.max(0, working.length - 2); i--) {
    const tokenNorm = normalizeSearchText(working[i]);
    const tokenShort = normalizeSearchText(stripAdminPrefix(working[i]));
    const found = provinces.find((p) => {
      const pNorm = normalizeSearchText(p.name);
      const pShort = normalizeSearchText(stripAdminPrefix(p.name));
      return (
        pNorm === tokenNorm ||
        pShort === tokenShort ||
        (tokenShort === "hcm" && pShort === "ho chi minh") ||
        (tokenShort === "tp hcm" && pShort === "ho chi minh")
      );
    });
    if (found) {
      matchedProvince = found;
      provinceIdx = i;
      break;
    }
  }

  if (!matchedProvince) {
    return { provinceName: "", wardName: "", detail: fullAddress.trim() };
  }

  let matchedWard: VnWardOption | null = null;
  let wardIdx = -1;
  for (let i = provinceIdx - 1; i >= Math.max(0, provinceIdx - 2); i--) {
    const tokenNorm = normalizeSearchText(working[i]);
    const tokenShort = normalizeSearchText(stripAdminPrefix(working[i]));
    const found = matchedProvince.wards.find((w) => {
      const wNorm = normalizeSearchText(w.name);
      const wShort = normalizeSearchText(stripAdminPrefix(w.name));
      return wNorm === tokenNorm || wShort === tokenShort;
    });
    if (found) {
      matchedWard = found;
      wardIdx = i;
      break;
    }
  }

  const cutoff = wardIdx >= 0 ? wardIdx : provinceIdx;
  const detail = working.slice(0, cutoff).join(", ").trim();

  return {
    provinceName: matchedProvince.name,
    wardName: matchedWard?.name ?? "",
    detail,
  };
}

let cachedProvinces: VnProvinceOption[] | null = null;
let inflightProvinces: Promise<VnProvinceOption[]> | null = null;

export async function fetchVnAdminUnits(): Promise<VnProvinceOption[]> {
  if (cachedProvinces) return cachedProvinces;
  if (inflightProvinces) return inflightProvinces;

  inflightProvinces = fetch("/api/location/admin-units", {
    cache: "force-cache",
  })
    .then(async (res) => {
      if (!res.ok) throw new Error("Không tải được danh sách Tỉnh/Xã.");
      const data = (await res.json()) as { provinces?: VnProvinceOption[] };
      const list = Array.isArray(data.provinces) ? data.provinces : [];
      cachedProvinces = list;
      return list;
    })
    .finally(() => {
      inflightProvinces = null;
    });

  return inflightProvinces;
}
