import HelpCenter from "../../frontend/support/HelpCenter";
import { supportReturnTo } from "../../lib/support-navigation.mjs";
export default async function ShipperHelpPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  return <HelpCenter returnTo={supportReturnTo(query.returnTo)} />;
}
