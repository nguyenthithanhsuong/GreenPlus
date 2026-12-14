"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/lib/stores/authStore";
import type { SavedAddress } from "./address-types";

export const CUSTOMER_ADDRESSES_KEY = "customer-addresses";
const EMPTY_ADDRESSES: SavedAddress[] = [];

/** Shared address book; the address chosen for an order stays in that screen. */
export function useCustomerAddresses() {
  const initialized = useAuthStore((state) => state.initialized);
  const userId = useAuthStore((state) =>
    state.isAuthenticated ? state.user?.user_id ?? "" : "",
  );
  const sessionId = useAuthStore((state) => state.session?.session_id ?? "");
  const queryClient = useQueryClient();
  const queryKey = [CUSTOMER_ADDRESSES_KEY, userId, sessionId] as const;
  const isCurrentSession = () => {
    const auth = useAuthStore.getState();
    return Boolean(
      userId && auth.isAuthenticated && auth.user?.user_id === userId &&
      auth.session?.session_id === sessionId,
    );
  };
  const query = useQuery({
    queryKey,
    enabled: Boolean(userId && sessionId),
    queryFn: async ({ signal }): Promise<SavedAddress[]> => {
      if (!isCurrentSession()) throw new Error("Phiên đăng nhập đã thay đổi.");
      const response = await fetch("/api/account/addresses", {
        cache: "no-store",
        signal,
      });
      const data = (await response.json()) as {
        items?: SavedAddress[];
        error?: string;
      };
      if (!response.ok || !Array.isArray(data.items)) {
        throw new Error(data.error || "Không tải được sổ địa chỉ.");
      }
      if (!isCurrentSession()) throw new Error("Phiên đăng nhập đã thay đổi.");
      return data.items;
    },
    staleTime: 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });

  async function publishSavedAddress(saved: SavedAddress) {
    await queryClient.cancelQueries({ queryKey });
    if (!isCurrentSession()) throw new Error("Phiên đăng nhập đã thay đổi.");
    queryClient.setQueryData<SavedAddress[]>(queryKey, (previous = []) => {
      const rest = previous.filter((item) => item.id !== saved.id);
      return [saved, ...rest.map((item) =>
        saved.is_default ? { ...item, is_default: false } : item,
      )];
    });
    // The server owns ordering and the single-default rule. Refresh in the
    // background without discarding the confirmed saved row on a fetch error.
    void queryClient.invalidateQueries({ queryKey });
  }

  async function publishDeletedAddress(id: string) {
    await queryClient.cancelQueries({ queryKey });
    if (!isCurrentSession()) throw new Error("Phiên đăng nhập đã thay đổi.");
    queryClient.setQueryData<SavedAddress[]>(queryKey, (previous = []) =>
      previous.filter((item) => item.id !== id),
    );
    // The server may have assigned a new default after deletion.
    await queryClient.invalidateQueries({ queryKey });
  }

  return {
    addresses: userId ? query.data ?? EMPTY_ADDRESSES : EMPTY_ADDRESSES,
    loading: !initialized || Boolean(userId && query.isPending),
    fetching: query.isFetching,
    ready: initialized && (!userId || (query.data !== undefined && !query.isFetching)),
    error: query.error instanceof Error ? query.error.message : "",
    refetch: query.refetch,
    publishSavedAddress,
    publishDeletedAddress,
  };
}
