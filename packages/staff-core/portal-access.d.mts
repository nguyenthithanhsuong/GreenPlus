export type PortalRole = "admin" | "manager" | "employee";
export const PORTAL_ROLES: readonly PortalRole[];
export const ROLE_PAGES: Record<PortalRole, readonly string[]>;
export function asPortalRole(value: unknown): PortalRole | null;
export function canAccessPage(role: PortalRole, pathname: string): boolean;
export function canAccessApi(role: PortalRole, path: string, method: string): boolean;
