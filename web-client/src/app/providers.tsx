"use client";

import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuthStore } from "@/lib/stores/authStore";
import { CUSTOMER_ADDRESSES_KEY } from "../../frontend/addresses/useCustomerAddresses";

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
      }
    });
    useAuthStore.getState().restoreAuth();
    return unsubscribe;
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}
