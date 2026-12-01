import { enforceTotp } from "../../../packages/supabase-shared/src/account-actions.mjs";
import { consumeLoginAttempt, registerSession, sessionIsActive } from "../../../packages/supabase-shared/src/account-security.mjs";
import * as Sentry from "@sentry/nextjs";
import { logger } from "../lib/logger";
// Server-only: imported exclusively by Next.js route handlers.
import { cookies } from "next/headers";
import { shipperDb } from "./shipper-db";
import { SESSION_COOKIE } from "../lib/shipper-session";
import {
  verifyPassword,
  hashPassword,
} from "../lib/shipper-security.mjs";
import {
  sharedAuthSecret,
  createSharedShipperToken,
  verifySharedShipperToken,
} from "../lib/shipper-shared-auth.mjs";

export class ShipperError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

export type ShipperUser = {
  user_id: string;
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  status: string;
  image_url: string | null;
};

type UserWithPassword = ShipperUser & { password: string };

const basicFields = "user_id,name,email,phone,address,status,image_url";

function dbError(): never {
  throw new ShipperError(
    "Không thể truy cập dữ liệu Shipper",
    503,
    "DATABASE_UNAVAILABLE",
  );
}

export async function signInShipper(
  email: string,
  password: string,
  otp?: string,
): Promise<{ user: ShipperUser; token: string }> {
  let secret: string;
  try {
    secret = sharedAuthSecret();
  } catch {
    throw new ShipperError(
      "Chưa cấu hình khóa xác thực dùng chung GreenPlus",
      503,
      "SESSION_NOT_CONFIGURED",
    );
  }
  const db = shipperDb();
  try { await consumeLoginAttempt(db,email); } catch(error) { throw new ShipperError("Login unavailable or rate limited",Number((error as {status?:number}).status)||503,"LOGIN_LIMIT"); }
  const { data, error } = await db
    .from("users")
    .select(`${basicFields},password,roles!inner(is_shipper)`)
    .eq("email", email.trim().toLowerCase())
    .eq("roles.is_shipper", true)
    .limit(1)
    .maybeSingle();
  if (error) dbError();
  // Deliberately identical messages for nonexistent users, wrong passwords and wrong roles.
  const invalid = new ShipperError(
    "Email hoặc mật khẩu không đúng, hoặc tài khoản không có quyền Shipper",
    401,
    "INVALID_CREDENTIALS",
  );
  const user = data as unknown as UserWithPassword | null;
  if (
    !user ||
    user.status !== "active" ||
    !(await verifyPassword(password, user.password))
  )
    throw invalid;
  if (!user.password.startsWith("pbkdf2$")) {
    const { error: upgradeError } = await db
      .from("users")
      .update({ password: await hashPassword(password) })
      .eq("user_id", user.user_id)
      .eq("password", user.password);
    if (upgradeError) dbError();
  }
  const publicUser: ShipperUser = {
    user_id: user.user_id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    address: user.address,
    status: user.status,
    image_url: user.image_url ?? null,
  };
  const token = createSharedShipperToken(publicUser, secret);
  try { await enforceTotp(db,user.user_id,"shipper",otp); } catch(error) { throw new ShipperError(error instanceof Error?error.message:"MFA unavailable",Number((error as {status?:number}).status)||503,"MFA_REQUIRED"); }
  await registerSession(db,token,user.user_id,"shipper",28800);
  return { user: publicUser, token };
}

export async function requireShipper(): Promise<ShipperUser> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  let secret: string;
  try {
    secret = sharedAuthSecret();
  } catch {
    throw new ShipperError(
      "Chưa cấu hình khóa xác thực dùng chung GreenPlus",
      503,
      "SESSION_NOT_CONFIGURED",
    );
  }
  const userId = verifySharedShipperToken(token, secret);
  if (!userId)
    throw new ShipperError(
      "Phiên đăng nhập đã hết hạn",
      401,
      "SESSION_INVALID",
    );
  if (!token || !(await sessionIsActive(shipperDb(),token,userId,"shipper"))) throw new ShipperError("Session revoked",401,"SESSION_INVALID");
  // Never trust only cookie claims: check current shipper role and active status every request.
  const { data, error } = await shipperDb()
    .from("users")
    .select(`${basicFields},roles!inner(is_shipper)`)
    .eq("user_id", userId)
    .eq("roles.is_shipper", true)
    .maybeSingle();
  if (error) dbError();
  if (!data || data.status !== "active")
    throw new ShipperError(
      "Tài khoản Shipper không còn quyền truy cập",
      403,
      "SHIPPER_DENIED",
    );
  const { user_id, name, email, phone, address, status, image_url } = data;
  return {
    user_id,
    name,
    email,
    phone,
    address,
    status,
    image_url: image_url ?? null,
  };
}

export function shipperApiError(error: unknown): {
  message: string;
  status: number;
  code: string;
} {
  if (error instanceof ShipperError)
    return { message: error.message, status: error.status, code: error.code };
  Sentry.captureException(error);
  logger.error("Unexpected Shipper API error", {
    code: "SHIPPER_INTERNAL_ERROR",
    type: error instanceof Error ? error.name : typeof error,
  });
  return {
    message: "Dịch vụ Shipper tạm thời gặp lỗi. Kiểm tra cấu hình server.",
    status: 503,
    code: "SHIPPER_INTERNAL_ERROR",
  };
}
