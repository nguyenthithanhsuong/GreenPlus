"use client";

import { Suspense, useEffect, useState } from "react";
import { CustomerLocationObserver } from "../../frontend/shared/useCustomerLocation";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuthStore } from "@/lib/stores/authStore";
import { CUSTOMER_ADDRESSES_KEY } from "../../frontend/addresses/useCustomerAddresses";
import { CUSTOMER_COMMERCE_SUMMARY_KEY } from "@/lib/commerce/summary-types";
import { CUSTOMER_COMMERCE_CHANGED } from "@/lib/commerce/commerce-events";

type AppProvidersProps = {
  children: React.ReactNode;
};

export function AppProviders({ children }: AppProvidersProps) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  useEffect(() => {
    const unsubscribe = useAuthStore.subscribe((state, previous) => {
      if (
        state.isAuthenticated !== previous.isAuthenticated ||
        state.user?.user_id !== previous.user?.user_id ||
        state.session?.session_id !== previous.session?.session_id
      ) {
        queryClient.removeQueries({ queryKey: [CUSTOMER_ADDRESSES_KEY] });
        queryClient.removeQueries({ queryKey: [CUSTOMER_COMMERCE_SUMMARY_KEY] });
      }
    });
    useAuthStore.getState().restoreAuth();
    return unsubscribe;
  }, [queryClient]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      // Coalesce batch-add/reorder responses. Cancel even an initial request
      // so a response started before the mutation cannot publish an old total.
      timer = setTimeout(() => {
        const filter = { queryKey: [CUSTOMER_COMMERCE_SUMMARY_KEY] };
        void queryClient.cancelQueries(filter).then(() => queryClient.invalidateQueries(filter));
      }, 50);
    };
    window.addEventListener(CUSTOMER_COMMERCE_CHANGED, refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(CUSTOMER_COMMERCE_CHANGED, refresh);
    };
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={null}><CustomerLocationObserver /></Suspense>
      {children}
    </QueryClientProvider>
  );
}
