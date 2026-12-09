"use client";

import { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

const subscribe = (notify: () => void) => {
  window.addEventListener("popstate", notify);
  window.addEventListener("hashchange", notify);
  return () => {
    window.removeEventListener("popstate", notify);
    window.removeEventListener("hashchange", notify);
  };
};
const snapshot = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

export function useCustomerLocation() {
  const pathname = usePathname();
  return useSyncExternalStore(subscribe, snapshot, () => pathname ?? "/dashboard");
}
