import { readBoundedJson } from "../../../../../../packages/ai-core/response.mjs";
import { withSentry } from "@/lib/with-sentry";
import { NextResponse } from "next/server";
import { AppError } from "../../../../../backend/core/errors";
import { authFacade } from "../../../../../backend/modules/admin-auth/facades/auth.facade";
import { AuthRepository as AdminAuthRepository } from "../../../../../backend/modules/admin-auth/auth.repository";
import { logger } from "@/lib/logger";

const ALLOWED_ROLES = new Set(["admin", "manager", "employee"]);

export const POST = withSentry(
  async (request) => {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return NextResponse.json({error:"Invalid origin"},{status:403});
    const start = Date.now();
    const body = await readBoundedJson(request,{maxBytes:8192}).catch(error=>{
      throw new AppError(error instanceof Error?error.message:"Invalid JSON",Number(error?.status) || 400);
    });
    const email = typeof body?.email === "string" ? body.email : "";
    const password = typeof body?.password === "string" ? body.password : "";

    logger.info("Admin sign-in attempt");

    if (!email || !password || email.length > 254 || password.length > 1024) {
      logger.error("Admin sign-in failed - missing credentials");
      throw new AppError("Email and password are required", 400);
    }

    let data;
    try {
      data = await authFacade.signIn({ email, password, otp: typeof body?.otp === "string" ? body.otp : undefined });
    } catch (error) {
      if (
        error instanceof AppError &&
        error.message.includes("account is not active") &&
        email
      ) {
        const errorResponse: { error: string; status?: string } = {
          error: error.message,
        };
        try {
          const repo = new AdminAuthRepository();
          const user = await repo.findUserByEmail(email.trim().toLowerCase());
          if (user) errorResponse.status = user.status;
        } catch {
          logger.error("Failed to fetch status for inactive account");
        }
        logger.warn("Admin sign-in failed", { status: error.statusCode });
        return NextResponse.json(errorResponse, { status: error.statusCode });
      }
      throw error;
    }

    const roleName =
      typeof data.role_name === "string" ? data.role_name.toLowerCase() : "";

    if (!roleName || !ALLOWED_ROLES.has(roleName)) {
      logger.warn("Admin sign-in blocked - unauthorized role", {
        roleName,
      });
      throw new AppError(
        "Only admin, manager, or employee can access this portal",
        403,
      );
    }

    logger.info("Admin sign-in success", {
      roleName,
      duration_ms: Date.now() - start,
    });

    const response = NextResponse.json({
      session: data.session,
      user: { ...data.user, role_name: roleName },
      role_name: roleName || null,
    });

    response.cookies.set("gp_admin_auth", data.session.access_token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 8,
    });

    return response;
  },
  { publicRoute: true },
);
