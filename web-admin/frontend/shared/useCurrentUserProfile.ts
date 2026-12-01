"use client";

import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "../../src/lib/stores/authStore";
import type { UserSummary } from "../../backend/modules/users/user-management.types";

export type CurrentUserProfile = {
  userId: string;
  storeId: string | null;
  name: string;
  email: string;
  phone: string;
  address: string;
  imageUrl: string | null;
  roleName: string;
  status: string;
};

const FALLBACK_AVATAR = "https://i.pravatar.cc/150?u=greenplus-default-user";

export function useCurrentUserProfile() {
  const initialized = useAuthStore((state) => state.initialized);
  const user = useAuthStore((state) => state.user);
  const session = useAuthStore((state) => state.session);

  // All consumers share the existing AppProviders QueryClient. A distinct
  // login session gets its own cache; never persist a bearer token in a key.
  const queryClient = useQueryClient();
  const accessToken = session?.access_token?.trim() ?? "";
  const userId = session?.user_id ?? "";
  const sessionId = session?.session_id ?? "";
  const enabled = Boolean(initialized && accessToken && userId && sessionId);
  const queryKey = ["admin-current-profile", userId, sessionId] as const;
  const profileQuery = useQuery({
    queryKey,
    enabled,
    staleTime: 30_000,
    gcTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async (): Promise<UserSummary | null> => {
      const response = await fetch("/api/users/me", {
        cache: "no-store",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const payload = (await response.json()) as { item?: UserSummary; error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Không thể tải hồ sơ người dùng");
      // Do not display a profile belonging to a different session identity.
      if (payload.item && payload.item.user_id !== userId) throw new Error("Profile identity mismatch");
      return payload.item ?? null;
    },
  });
  const dbUser = enabled && !profileQuery.isError ? profileQuery.data ?? null : null;
  const loading = enabled && profileQuery.isFetching;

  const profile = useMemo<CurrentUserProfile | null>(() => {
    if (!user && !dbUser) {
      return null;
    }

    const storedUser = user ?? null;

    const name =
      dbUser?.name?.trim() ||
      storedUser?.name?.trim() ||
      (storedUser?.email ? storedUser.email.split("@")[0] : "Người dùng");

    const imageUrl =
      dbUser?.image_url || storedUser?.image_url || FALLBACK_AVATAR;

    const roleName = dbUser?.role_name || storedUser?.role_name || "Admin";

    return {
      userId: dbUser?.user_id ?? storedUser?.user_id ?? "",
      storeId: dbUser?.store_id ?? storedUser?.store_id ?? null,
      name,
      email: dbUser?.email ?? storedUser?.email ?? "",
      phone: dbUser?.phone ?? storedUser?.phone ?? "",
      address: dbUser?.address ?? storedUser?.address ?? "",
      imageUrl,
      roleName,
      status: dbUser?.status ?? "active",
    };
  }, [dbUser, user]);

  return {
    initialized,
    loading,
    profile,
    refreshProfile: () => {
      if (enabled) void queryClient.invalidateQueries({ queryKey, exact: true });
    },
  };
}
