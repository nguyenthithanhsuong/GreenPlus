import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { cookieToken, revokeSession } from "../../../../../../packages/supabase-shared/src/account-security.mjs";
import { shipperIdentityDb as shipperDb } from "../../../../server/identity-db";
import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "../../../../lib/shipper-session";
async function handlerPOST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json(
      { error: "Nguồn yêu cầu không hợp lệ" },
      { status: 403 },
    );
  }
  const token = cookieToken(request,SESSION_COOKIE);
  if(token) { try { await revokeSession(shipperDb(),token); } catch { return NextResponse.json({error:"Session revocation unavailable"},{status:503}); } }
  const response = NextResponse.json(
    { signedOut: true },
    { headers: { "Cache-Control": "no-store" } },
  );
  response.cookies.set(SESSION_COOKIE, "", {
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
