import { sessionIsActive } from "../../../../packages/supabase-shared/src/account-security.mjs";
import { createHmac, timingSafeEqual } from "crypto";
import { identityDb as supabaseServer } from "../../core/identity-db";
import { requirePlatformMembership } from "../../core/platform-membership";

type VerifiedUser = {
  id: string;
  email: string | null;
  role: string;
};

type CustomSessionTokenPayload = {
  userId: string;
  email: string | null;
  role: string;
  sessionId: string;
  loginTime: string;
};

const CUSTOM_TOKEN_PREFIX = "gpv1";

export class AuthService {
  private getSessionSecret(): string {
    const secret =
      process.env.AUTH_HANDOFF_SECRET || process.env.AUTH_SESSION_SECRET;

    if (!secret) {
      throw new Error("Missing session secret");
    }

    return secret;
  }

  private verifyCustomToken(token: string): VerifiedUser {
    const parts = token.split(".");

    if (parts.length !== 3 || parts[0] !== CUSTOM_TOKEN_PREFIX) {
      throw new Error("Invalid session token");
    }

    const [, payload, signature] = parts;
    const expectedSignature = createHmac("sha256", this.getSessionSecret())
      .update(payload)
      .digest("base64url");

    if (signature.length !== expectedSignature.length) {
      throw new Error("Invalid session token");
    }

    if (
      !timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))
    ) {
      throw new Error("Invalid session token");
    }

    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as Partial<CustomSessionTokenPayload>;

    // The HMAC authenticates the claims but must not create a perpetual session.
    const issuedAt =
      typeof parsed.loginTime === "string" ? Date.parse(parsed.loginTime) : NaN;
    if (
      !Number.isFinite(issuedAt) ||
      issuedAt > Date.now() + 60_000 ||
      Date.now() - issuedAt > 8 * 60 * 60 * 1000
    ) {
      throw new Error("Session expired");
    }

    if (!parsed.userId || typeof parsed.userId !== "string") {
      throw new Error("Invalid session token");
    }

    return {
      id: parsed.userId,
      email: typeof parsed.email === "string" ? parsed.email : null,
      role: typeof parsed.role === "string" ? parsed.role : "",
    };
  }

  async verifySession(accessToken: string): Promise<VerifiedUser> {
    if (!accessToken) {
      throw new Error("Missing access token");
    }

    if (!accessToken.startsWith(`${CUSTOM_TOKEN_PREFIX}.`)) throw new Error("Unsupported session token");
    const identity=this.verifyCustomToken(accessToken);
    const normalizedRole = identity.role.toLowerCase();
    const portal =
      normalizedRole === "shipper" ? "shipper" :
      normalizedRole === "manager" || normalizedRole === "employee" ? "manager" :
      "admin";
    if(!(await sessionIsActive(supabaseServer,accessToken,identity.id,portal))) throw new Error("Session revoked");
    const {data,error}=await supabaseServer.from("users").select("status,roles(role_name)").eq("user_id",identity.id).maybeSingle();
    const roles=data?.roles as {role_name?:string}|{role_name?:string}[]|null|undefined;
    const role=Array.isArray(roles)?roles[0]?.role_name:roles?.role_name;
    if(error || !data || data.status!=="active" || role?.toLowerCase()!==identity.role.toLowerCase()) throw new Error("Account denied");
    if (role?.toLowerCase() === "admin") await requirePlatformMembership(identity.id);
    return identity;
  }
}
