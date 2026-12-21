"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/lib/stores/authStore";
import { CUSTOMER_COMMERCE_SUMMARY_KEY, type CustomerCommerceSummary } from "@/lib/commerce/summary-types";

/** Account/session scoped; the shopping store never changes the overall total. */
export function useCustomerCommerceSummary(requested = true) {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const initialized = useAuthStore((state) => state.initialized);
  const userId = useAuthStore((state) => state.isAuthenticated ? state.user?.user_id ?? "" : "");
  const sessionId = useAuthStore((state) => state.session?.session_id ?? "");
  const enabled = Boolean(requested && initialized && userId && sessionId);
  const query = useQuery({
    queryKey: [CUSTOMER_COMMERCE_SUMMARY_KEY, userId, sessionId],
    enabled,
    queryFn: async ({ signal }): Promise<CustomerCommerceSummary> => {
      const isCurrentSession = () => {
        const auth = useAuthStore.getState();
        return auth.isAuthenticated && auth.user?.user_id === userId && auth.session?.session_id === sessionId;
      };
      if (!isCurrentSession()) throw new Error("Phiên đăng nhập đã thay đổi.");
      const response = await fetch(`/api/account/commerce-summary?userId=${encodeURIComponent(userId)}`, {
        signal, credentials: "same-origin", cache: "no-store",
      });
      if (!response.ok) throw new Error("Chưa tải được tổng số mặt hàng trong giỏ.");
      const summary = await response.json() as CustomerCommerceSummary;
      if (!isCurrentSession() || summary.userId !== userId) throw new Error("Phiên đăng nhập đã thay đổi.");
      return summary;
    },
    staleTime: 15_000,
    gcTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: false,
  });
  useEffect(() => {
    if (!enabled) return;
    // The shared header can survive navigation. Recheck external order changes
    // on arrival without clearing the displayed count or duplicating a fetch.
    void queryClient.invalidateQueries({
      queryKey: [CUSTOMER_COMMERCE_SUMMARY_KEY, userId, sessionId], exact: true,
    }, { cancelRefetch: false });
  }, [pathname, enabled, userId, sessionId, queryClient]);
  return {
    ...query,
    data: enabled ? query.data : undefined,
    signedIn: Boolean(userId),
    loading: !initialized || (enabled && query.isPending),
  };
}
