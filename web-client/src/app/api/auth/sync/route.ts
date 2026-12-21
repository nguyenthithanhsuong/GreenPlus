import { withProviderRoute } from "../../../../../../packages/supabase-shared/src/control-plane.mjs";
import { cookieToken, revokeSession } from "../../../../../../packages/supabase-shared/src/account-security.mjs";
import { identityDb as supabaseServer } from "../../../../../backend/core/identity-db";
import { NextResponse } from "next/server";

async function handlerDELETE(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Nguồn yêu cầu không hợp lệ" }, { status: 403 });
  }
  const token = cookieToken(request,"gp_customer_auth");
  if(token) { try { await revokeSession(supabaseServer,token); } catch { return NextResponse.json({error:"Session revocation unavailable"},{status:503}); } }
  const response = NextResponse.json(
    { cleared: true },
    { headers: { "Cache-Control": "private, no-store" } },
  );
  response.cookies.set("gp_customer_auth", "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}

export const dynamic = "force-dynamic";

export const DELETE = withProviderRoute(handlerDELETE);
