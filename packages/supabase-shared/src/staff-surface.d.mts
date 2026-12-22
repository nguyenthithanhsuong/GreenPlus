export type StaffSurface = 'admin' | 'manager';
export const STAFF_SURFACES: Readonly<Record<StaffSurface, { readonly roles: readonly string[]; readonly cookie: string; readonly storeCookie: string }>>;
export function staffSurface(value: unknown): StaffSurface;
export function staffRoleAllowed(surface: StaffSurface, role: unknown): boolean;
export function staffRequestHeaders(headers: Headers, surface: StaffSurface, pathname?: string): Headers;
export function staffCookiePattern(kind: "auth" | "store", surface?: StaffSurface): RegExp;
export function staffCookieNameFor(surface?: StaffSurface): string;
