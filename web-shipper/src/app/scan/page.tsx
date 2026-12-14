import LazyScan from "../../frontend/scan/LazyScan";
import { requireShipperPage } from "../../server/require-page-session";

export const dynamic = "force-dynamic";

export default async function ScanPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireShipperPage();
  const query = await searchParams;
  return (
    <LazyScan
      initialOrderId={typeof query.orderId === "string" ? query.orderId : ""}
    />
  );
}
