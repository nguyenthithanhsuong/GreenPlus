import ShipperSupport from "../../frontend/ai/ShipperSupport";
import { requireShipperPage } from "../../server/require-page-session";
import { supportReturnTo } from "../../lib/support-navigation.mjs";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireShipperPage();
  const query = await searchParams;
  return (
    <ShipperSupport
      initialOrderId={typeof query.orderId === "string" ? query.orderId : ""}
      initialStoreId={typeof query.storeId === "string" ? query.storeId : ""}
      returnTo={supportReturnTo(query.returnTo)}
    />
  );
}
