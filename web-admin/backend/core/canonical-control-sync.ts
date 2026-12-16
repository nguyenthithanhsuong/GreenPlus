import { selectBackend } from "../../../packages/supabase-shared/src/backend-provider.mjs";
import { AppError } from "./errors";
import { extractAdminToken } from "./portal-tenant-db";

export type ControlSyncPayload = {
  storeId?: string | null;
  userId?: string | null;
  roleId?: string | null;
  deletedStoreId?: string;
  deletedUserId?: string;
  deletedRoleId?: string;
  storeStatus?: string;
};

export async function syncCanonicalControl(
  request: Request,
  payload: ControlSyncPayload,
): Promise<void> {
  if (selectBackend() !== "docker-multitenant") return;
  const key = process.env.GREENPLUS_CANONICAL_IDENTITY_KEY ?? "";
  const session = extractAdminToken(request);
  if (!/^[a-f0-9]{64}$/.test(key) || !session) {
    throw new AppError("Canonical control sync unavailable", 503);
  }
  const response = await fetch("http://127.0.0.1:4200/v1/control/sync", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-greenplus-identity-key": key,
      "x-greenplus-session": session,
    },
    body: JSON.stringify(payload),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const status = [400, 401, 403, 404, 409].includes(response.status)
      ? response.status
      : 503;
    throw new AppError("Failed to synchronize canonical control projection", status);
  }
}
