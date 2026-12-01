export const SESSION_HOURS: number;
export function sharedAuthSecret(env?: NodeJS.ProcessEnv): string;
export function createSharedShipperToken(user: {user_id: string; email: string; role_name?: "admin" | "shipper"}, secret: string, now?: number): string;
export function verifySharedShipperToken(token: string | undefined, secret: string, now?: number, expectedRole?: "admin" | "shipper"): string | null;
export function shipperPortalRole(roles: unknown): "admin" | "shipper" | null;
