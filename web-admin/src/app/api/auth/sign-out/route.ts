import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { staffCookieName, staffStoreCookieName } from "@/lib/staff-surface";
import { cookieToken, revokeSession } from "../../../../../../packages/supabase-shared/src/account-security.mjs";
import { identityDb as supabaseServer } from "../../../../../backend/core/identity-db";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

async function handlerPOST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Nguồn yêu cầu không hợp lệ" }, { status: 403 });
  }
  const token = cookieToken(request,staffCookieName);
  if(token) { try { await revokeSession(supabaseServer,token); } catch { return NextResponse.json({error:"Session revocation unavailable"},{status:503}); } }
  const response = NextResponse.json(
    { signedOut: true },
    { headers: { "Cache-Control": "private, no-store" } },
  );
  response.cookies.set(staffCookieName, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  response.cookies.set(staffStoreCookieName, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}

export const dynamic = "force-dynamic";

export const POST = withProviderRoute(handlerPOST);
