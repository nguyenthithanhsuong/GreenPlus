"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useAuthStore } from "@/lib/stores/authStore";
import { useSelectedStoreId } from "@/lib/stores/use-selected-store";
import { storeFetch as fetchAtStore } from "@/lib/stores/store-fetch";
import { COMMERCE_STORE_CHANGE_EVENT, commerceScope, commerceStoreParam, selectCommerceStore, selectedCommerceStore } from "@/lib/stores/commerce-selection";
import { useCustomerLocation } from "../shared/useCustomerLocation";
import { useActiveStores } from "./useActiveStores";
import { useCustomerCommerceSummary } from "./useCustomerCommerceSummary";
import { commerceOptions } from "./commerce-options";

const subscribe = (notify: () => void) => {
  window.addEventListener(COMMERCE_STORE_CHANGE_EVENT, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(COMMERCE_STORE_CHANGE_EVENT, notify);
    window.removeEventListener("storage", notify);
  };
};

/** Capture the screen's store for requests; never overwrite the shopping choice. */
export function useCurrentStore() {
  const href = useCustomerLocation();
  const scope = commerceScope(href);
  const initialized = useAuthStore(state => state.initialized);
  const userId = useAuthStore(state => state.isAuthenticated ? state.user?.user_id ?? "" : "");
  const shoppingId = useSelectedStoreId();
  const saved = useSyncExternalStore(subscribe, () => scope ? selectedCommerceStore(userId, scope) : null, () => null);
  const stores = useActiveStores(Boolean(scope));
  const summary = useCustomerCommerceSummary(Boolean(scope));
  const list = stores.data ?? [];
  const explicit = scope ? commerceStoreParam(href) : null;
  const validSaved = list.some(store => store.store_id === saved) ? saved : null;
  const options = scope ? commerceOptions(list, summary.data?.stores, explicit ?? validSaved) : [];
  const loading = Boolean(scope && (!initialized || (userId && (stores.isPending || (summary.isPending && !summary.data)))));
  const storeId = !scope ? shoppingId : !userId || loading ? null
    : explicit ? list.some(store => store.store_id === explicit) ? explicit : null
    : validSaved ?? (options.some(store => store.store_id === shoppingId) ? shoppingId : options[0]?.store_id ?? null);

  useEffect(() => {
    if (scope && userId && storeId) selectCommerceStore(userId, scope, storeId);
  }, [scope, userId, storeId]);

  const storeFetch = useCallback((input: string, init: RequestInit = {}) => fetchAtStore(input, init, storeId), [storeId]);
  return { storeId, storeFetch, scope, href, userId, options, stores, summary, loading };
}
