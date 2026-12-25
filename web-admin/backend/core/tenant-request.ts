import { staffCookiePattern, staffRoleAllowed, staffSurface } from "../../../packages/supabase-shared/src/staff-surface.mjs";
import { AuthService } from "../modules/auth/auth.service";
import { AppError } from "./errors";
import { controlPlaneDb } from "./identity-db";
import { requirePlatformMembership } from "./platform-membership";

import type { TenantScope } from "./tenant-store";

type RoleFlags = {
  is_admin?: boolean;
  is_manager?: boolean;
  is_employee?: boolean;
};
const getRole = (value: unknown): RoleFlags | null => {
  if (Array.isArray(value)) return (value[0] as RoleFlags) ?? null;
  return value && typeof value === "object" ? (value as RoleFlags) : null;
};

export async function resolveTenantScope(
  request: Request,
): Promise<TenantScope | null> {
  const cookie = request.headers.get("cookie") ?? "";
  const cookieMatch = cookie.match(staffCookiePattern("auth"));
  let cookieToken = "";
  if (cookieMatch?.[1]) {
    try {
      cookieToken = decodeURIComponent(cookieMatch[1]).trim();
    } catch {
      throw new AppError("Unauthorized", 401);
    }
  }
  const authHeader = request.headers.get("authorization") ?? "";
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice("bearer ".length).trim()
    : "";
  const token = cookieToken || bearerToken;
  if (!token) throw new AppError("Unauthorized", 401);

  let userId: string;
  let sessionRole: string;
  try {
    const identity = await new AuthService().verifySession(token);
    userId = identity.id;
    sessionRole = identity.role.toLowerCase();
  } catch {
    throw new AppError("Unauthorized", 401);
  }

  if (!staffRoleAllowed(staffSurface(process.env.NEXT_PUBLIC_STAFF_SURFACE), sessionRole)) throw new AppError("Forbidden", 403);
  const db = controlPlaneDb();
  const { data: user, error } = await db
    .from("users")
    .select("user_id,store_id,status,roles(is_admin,is_manager,is_employee)")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new AppError("Could not verify the current account", 503);
  if (!user || user.status !== "active") throw new AppError("Forbidden", 403);
  const role = getRole(user.roles);
  if (role?.is_admin) {
    // A role flag alone must not grant unrestricted service-role reads/writes.
    if (sessionRole !== "admin") throw new AppError("Forbidden", 403);
    await requirePlatformMembership(userId);
    return null;
  }
  if (!role?.is_manager && !role?.is_employee)
    throw new AppError("Forbidden", 403);

  const { data: memberships, error: membersError } = await db
    .from("store_members")
    .select("store_id")
    .eq("user_id", userId)
    .eq("status", "active");
  if (membersError)
    throw new AppError("Could not verify store membership", 503);
  const allowed = new Set(
    (memberships ?? []).map((item) => String(item.store_id)),
  );
  // users.store_id is a default-store hint, NOT an authorization grant.
  // Revoking store_members must immediately remove employee access.
  if (role.is_manager) {
    const { data: managed, error: managedError } = await db
      .from("stores")
      .select("store_id")
      .eq("manager_id", userId);
    if (managedError)
      throw new AppError("Could not verify store ownership", 503);
    for (const item of managed ?? []) allowed.add(String(item.store_id));
  }
  if (!allowed.size) throw new AppError("No authorized store is assigned", 403);

  const cookieStore = cookie.match(staffCookiePattern("store"))?.[1];
  const explicit = request.headers.get("x-greenplus-store-id");
  if (explicit && !allowed.has(explicit))
    throw new AppError("Store access denied", 403);
  const preferred =
    typeof user.store_id === "string" && allowed.has(user.store_id)
      ? user.store_id
      : [...allowed].sort()[0];
  const selected =
    explicit ??
    (cookieStore && allowed.has(cookieStore) ? cookieStore : preferred);
  return {
    userId,
    role: role.is_manager ? "manager" : "employee",
    storeIds: [selected],
  };
}
