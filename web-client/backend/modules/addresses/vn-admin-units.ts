import fs from "node:fs";
import path from "node:path";

export type VnWard = {
  code: number;
  name: string;
};

export type VnProvince = {
  code: number;
  name: string;
  wards: VnWard[];
};

function loadVnProvinces2025(): VnProvince[] {
  const candidates = [
    path.join(process.cwd(), "src", "data", "vn-admin-2025.json"),
    path.join(process.cwd(), "web-client", "src", "data", "vn-admin-2025.json"),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, "utf8")) as VnProvince[];
    }
  }
  return [];
}

export const VN_PROVINCES_2025: VnProvince[] = loadVnProvinces2025();

/**
 * Normalize Vietnamese text for accent-insensitive, case-insensitive matching.
 * Handles Unicode combining marks and Vietnamese đ/Đ.
 */
export function normalizeViText(input: string): string {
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

/**
 * Strip administrative prefixes ("Tỉnh", "Thành phố", "Phường", "Xã", "Thị trấn", "Đặc khu")
 * for clean comparisons against OpenStreetMap labels.
 */
export function stripAdminPrefix(name: string): string {
  return name
    .replace(
      /^(?:thành phố|tp\.?|tỉnh|phường|p\.?|xã|thị trấn|tt\.?|đặc khu)\s+/i,
      "",
    )
    .trim();
}

/**
 * Official 2025 Vietnam provincial mergers (Nghị quyết 202/2025/QH15).
 * Maps each merged new province's normalized short name to its pre-2025
 * constituent province names so OpenStreetMap/Nominatim lookups still succeed
 * while OSM finishes migrating administrative boundaries.
 */
const MERGED_PROVINCE_ALIASES: Record<string, string[]> = {
  "tuyen quang": ["Tuyên Quang", "Hà Giang"],
  "lao cai": ["Lào Cai", "Yên Bái"],
  "thai nguyen": ["Thái Nguyên", "Bắc Kạn"],
  "phu tho": ["Phú Thọ", "Vĩnh Phúc", "Hòa Bình"],
  "bac ninh": ["Bắc Ninh", "Bắc Giang"],
  "hung yen": ["Hưng Yên", "Thái Bình"],
  "hai phong": ["Hải Phòng", "Hải Dương"],
  "ninh binh": ["Ninh Bình", "Hà Nam", "Nam Định"],
  "quang tri": ["Quảng Trị", "Quảng Bình"],
  "da nang": ["Đà Nẵng", "Quảng Nam"],
  "quang ngai": ["Quảng Ngãi", "Kon Tum"],
  "gia lai": ["Gia Lai", "Bình Định"],
  "khanh hoa": ["Khánh Hòa", "Ninh Thuận"],
  "lam dong": ["Lâm Đồng", "Đắk Nông", "Bình Thuận"],
  "dak lak": ["Đắk Lắk", "Phú Yên"],
  "ho chi minh": ["Thành phố Hồ Chí Minh", "Bình Dương", "Bà Rịa - Vũng Tàu"],
  "dong nai": ["Đồng Nai", "Bình Phước"],
  "tay ninh": ["Tây Ninh", "Long An"],
  "can tho": ["Cần Thơ", "Sóc Trăng", "Hậu Giang"],
  "vinh long": ["Vĩnh Long", "Bến Tre", "Trà Vinh"],
  "dong thap": ["Đồng Tháp", "Tiền Giang"],
  "ca mau": ["Cà Mau", "Bạc Liêu"],
  "an giang": ["An Giang", "Kiên Giang"],
};

export function getPreMergerProvinceNames(provinceName: string): string[] {
  const shortKey = normalizeViText(stripAdminPrefix(provinceName));
  const merged = MERGED_PROVINCE_ALIASES[shortKey];
  if (merged && merged.length > 0) {
    return merged;
  }
  return [provinceName.trim()];
}

export function findProvinceByName(input?: string | null): VnProvince | null {
  if (!input) return null;
  const target = normalizeViText(input);
  const targetShort = normalizeViText(stripAdminPrefix(input));
  if (!targetShort) return null;

  return (
    VN_PROVINCES_2025.find((p) => {
      const full = normalizeViText(p.name);
      const short = normalizeViText(stripAdminPrefix(p.name));
      return (
        full === target ||
        short === targetShort ||
        (targetShort === "hcm" && short === "ho chi minh") ||
        (targetShort === "tp hcm" && short === "ho chi minh") ||
        (targetShort === "tphcm" && short === "ho chi minh") ||
        (targetShort === "hn" && short === "ha noi")
      );
    }) ?? null
  );
}

export function findWardInProvince(
  province: VnProvince,
  input?: string | null,
): VnWard | null {
  if (!input) return null;
  const target = normalizeViText(input);
  const targetShort = normalizeViText(stripAdminPrefix(input));
  if (!targetShort) return null;

  return (
    province.wards.find((w) => {
      const full = normalizeViText(w.name);
      const short = normalizeViText(stripAdminPrefix(w.name));
      return full === target || short === targetShort;
    }) ?? null
  );
}

/**
 * Extract (province, ward, detail) from a comma-separated Vietnamese address string
 * using the official 2025 2-tier catalog.
 */
export function parseStructuredVietnameseAddress(rawAddress: string): {
  province: VnProvince | null;
  ward: VnWard | null;
  detail: string;
} {
  const parts = rawAddress
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    return { province: null, ward: null, detail: "" };
  }

  // Strip trailing "Việt Nam" / "Vietnam" if present
  const working = [...parts];
  if (
    working.length > 1 &&
    /^(?:vi[eệ]t\s*nam|vn)$/i.test(working[working.length - 1])
  ) {
    working.pop();
  }

  let province: VnProvince | null = null;
  let provinceIndex = -1;
  for (let i = working.length - 1; i >= Math.max(0, working.length - 2); i--) {
    const found = findProvinceByName(working[i]);
    if (found) {
      province = found;
      provinceIndex = i;
      break;
    }
  }

  if (!province) {
    return { province: null, ward: null, detail: rawAddress.trim() };
  }

  let ward: VnWard | null = null;
  let wardIndex = -1;
  for (let i = provinceIndex - 1; i >= Math.max(0, provinceIndex - 2); i--) {
    const found = findWardInProvince(province, working[i]);
    if (found) {
      ward = found;
      wardIndex = i;
      break;
    }
  }

  const cutoff = wardIndex >= 0 ? wardIndex : provinceIndex;
  const detail = working.slice(0, cutoff).join(", ").trim();

  return { province, ward, detail };
}
