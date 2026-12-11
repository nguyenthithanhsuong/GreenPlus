import ShipperAiChat from "../../../frontend/ai/ShipperAiChat";
import { requireShipperPage } from "../../../server/require-page-session";
import { supportId } from "../../../lib/support-navigation.mjs";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ storeId?: string }>;
}) {
  await requireShipperPage();
  const query = await searchParams;
  return (
    <ShipperAiChat
      initialStoreId={supportId(query.storeId) ? query.storeId : ""}
    />
  );
}
