const CUSTOMER_ORIGIN = "https://customer.local";

/** Only accept a local page as a return destination. */
export function customerReturnHref(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u0020\u007f]/.test(value)) return fallback;
  try {
    const url = new URL(value, CUSTOMER_ORIGIN);
    return url.origin === CUSTOMER_ORIGIN ? `${url.pathname}${url.search}${url.hash}` : fallback;
  } catch {
    return fallback;
  }
}

export function customerSupportHref(destination: string, source: string): string {
  const url = new URL(destination, CUSTOMER_ORIGIN);
  url.searchParams.set("returnTo", customerReturnHref(source));
  return `${url.pathname}${url.search}${url.hash}`;
}
