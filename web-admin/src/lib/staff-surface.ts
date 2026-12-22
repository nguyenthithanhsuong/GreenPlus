import { STAFF_SURFACES, staffSurface, staffRoleAllowed } from "../../../packages/supabase-shared/src/staff-surface.mjs";
export const currentStaffSurface = staffSurface(process.env.NEXT_PUBLIC_STAFF_SURFACE);
export const staffCookieName = STAFF_SURFACES[currentStaffSurface].cookie;
export const staffStoreCookieName = STAFF_SURFACES[currentStaffSurface].storeCookie;
export const isStaffRole = (role: unknown) => staffRoleAllowed(currentStaffSurface, role);
export { staffCookiePattern } from "../../../packages/supabase-shared/src/staff-surface.mjs";
