import Orders from "../../../frontend/orders/components/Orders";
import { customerReturnHref } from "../../../frontend/shared/support-navigation";

export default async function OrdersPage({ searchParams }: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const params = await searchParams;
  const candidate = customerReturnHref(params.returnTo);
  const returnHref = new URL(candidate, "https://customer.local").pathname === "/cart"
    ? candidate : "/dashboard";
  return <Orders returnHref={returnHref} />;
}
