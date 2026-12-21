import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { currentStaffSurface, isStaffRole, staffCookieName } from "@/lib/staff-surface";
import { NextResponse } from "next/server";
import { cookieToken } from "../../../../../../packages/supabase-shared/src/account-security.mjs";
import { AuthService } from "../../../../../backend/modules/auth/auth.service";
import { getIdentityDb as createServiceRoleSupabaseClient } from "../../../../../backend/core/identity-db";
import { asPortalRole } from "../../../../lib/portal-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store" };

type RoleRow = { role_name?: string | null };

async function handlerGET(request: Request) {
  // Avoid the legacy Admin cookie alias and read the current portal's HttpOnly cookie.
  const token = cookieToken(request, staffCookieName);
  if (!token) {
    if (process.env.NODE_ENV === "development" && process.env.GREENPLUS_STAFF_SESSION_DEBUG === "true") console.info("[Staff Session Debug]", {
      surface: currentStaffSurface,
      cookieName: staffCookieName,
      result: "missing-cookie",
    });
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noStore });
  }
  let identity: { id: string; role: string };
  try {
    identity = await new AuthService().verifySession(token);
  } catch {
    if (process.env.NODE_ENV === "development" && process.env.GREENPLUS_STAFF_SESSION_DEBUG === "true") console.info("[Staff Session Debug]", {
      surface: currentStaffSurface,
      cookieName: staffCookieName,
      result: "session-verification-failed",
    });
    return NextResponse.json({ error: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn" }, { status: 401, headers: noStore });
  }
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("users")
    .select("user_id,status,roles(role_name)")
    .eq("user_id", identity.id)
    .maybeSingle();
  if (error) {
    return NextResponse.json({ error: "Không thể xác minh quyền truy cập" }, { status: 503, headers: noStore });
  }
  const rawRoles = data?.roles as RoleRow | RoleRow[] | null | undefined;
  const currentRole = asPortalRole(Array.isArray(rawRoles) ? rawRoles[0]?.role_name : rawRoles?.role_name);
  if (process.env.NODE_ENV === "development" && process.env.GREENPLUS_STAFF_SESSION_DEBUG === "true") {
    console.info("[Staff Session Debug]", {
      surface: currentStaffSurface,
      envSurface: process.env.NEXT_PUBLIC_STAFF_SURFACE,
      cookieName: staffCookieName,
      accountFound: Boolean(data),
      accountStatus: data?.status,
      currentRole,
      sessionRole: asPortalRole(identity.role),
      staffRoleAllowed: isStaffRole(currentRole),
      roleMatches: currentRole === asPortalRole(identity.role),
    });
  }
  if (!data || data.status !== "active" || !currentRole || !isStaffRole(currentRole) || currentRole !== asPortalRole(identity.role)) {
    return NextResponse.json({ error: "Tài khoản hoặc quyền truy cập đã thay đổi" }, { status: 403, headers: noStore });
  }
  return NextResponse.json({ userId: data.user_id, role: currentRole }, { headers: noStore });
}

export const GET = withProviderRoute(handlerGET);
