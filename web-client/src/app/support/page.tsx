import CustomerSupport from "../../../frontend/ai/CustomerSupport";
import { customerReturnHref } from "../../../frontend/shared/support-navigation";

export default async function Page({ searchParams }: { searchParams: Promise<{ orderId?: string | string[]; returnTo?: string | string[] }> }) {
  const params = await searchParams;
  const value = params.orderId;
  const orderId = typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : "";
  const returnHref = customerReturnHref(params.returnTo, orderId ? `/orders/${encodeURIComponent(orderId)}` : "/dashboard");
  return <CustomerSupport initialOrderId={orderId} returnHref={returnHref} />;
}
