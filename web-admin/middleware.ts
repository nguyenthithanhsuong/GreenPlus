import type { NextRequest } from "next/server";
import { staffMiddleware } from "../packages/staff-core/middleware";

export async function middleware(request: NextRequest) {
  return staffMiddleware(request, "admin");
}
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|public).*)"],
};
