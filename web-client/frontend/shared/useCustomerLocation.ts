"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const LOCATION_CHANGE = "greenplus:customer-location-changed";

const subscribe = (notify: () => void) => {
  window.addEventListener("popstate", notify);
  window.addEventListener("hashchange", notify);
  window.addEventListener(LOCATION_CHANGE, notify);
  return () => {
    window.removeEventListener("popstate", notify);
    window.removeEventListener("hashchange", notify);
    window.removeEventListener(LOCATION_CHANGE, notify);
  };
};
const snapshot = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

export function useCustomerLocation() {
  const pathname = usePathname();
  return useSyncExternalStore(subscribe, snapshot, () => pathname ?? "/dashboard");
}

/** Observe Next query-only navigation without patching browser history methods.
 * Mount this null component inside its own Suspense boundary, so static page
 * content keeps rendering normally while search parameters become available.
 */
export function CustomerLocationObserver() {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  useEffect(() => {
    window.dispatchEvent(new Event(LOCATION_CHANGE));
  }, [pathname, query]);
  return null;
}
