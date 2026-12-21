"use client";

import { useQuery } from "@tanstack/react-query";
import type { ActiveStore } from "@/lib/stores/store-selection";

export function useActiveStores(enabled = true) {
  return useQuery({
    queryKey: ["customer-active-stores"],
    enabled,
    queryFn: async ({ signal }): Promise<ActiveStore[]> => {
      const response = await fetch("/api/stores", { cache: "no-store", signal });
      if (!response.ok) throw new Error("Không tải được cửa hàng");
      const data = await response.json() as { items?: ActiveStore[] };
      if (!Array.isArray(data.items)) throw new Error("Không tải được cửa hàng");
      return data.items;
    },
    staleTime: 0,
    gcTime: 30 * 60_000,
    refetchOnMount: "always",
    retry: false,
  });
}
