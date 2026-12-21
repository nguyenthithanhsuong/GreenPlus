import { withProviderRead } from "../../../packages/supabase-shared/src/control-plane.mjs";
import { redirect } from "next/navigation";
import { requireShipper, ShipperError } from "./shipper-auth";

async function checkPageSession(): Promise<void> {
  try {
    await requireShipper();
  } catch (error) {
    if (error instanceof ShipperError && (error.status === 401 || error.status === 403)) {
      redirect("/login");
    }
    throw error;
  }
}

export async function requireShipperPage(): Promise<void> {
  await withProviderRead(checkPageSession);
}
