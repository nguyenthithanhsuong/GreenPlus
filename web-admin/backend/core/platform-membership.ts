import { AppError } from "./errors";
import { controlPlaneDb } from "./identity-db";

export async function hasPlatformMembership(userId: string): Promise<boolean> {
  const { data, error } = await controlPlaneDb()
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new AppError("Could not verify platform membership", 503);
  return data?.user_id === userId;
}

export async function requirePlatformMembership(userId: string): Promise<void> {
  if (!(await hasPlatformMembership(userId))) throw new AppError("Forbidden", 403);
}
