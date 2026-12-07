import { create } from "zustand";

export type CartToastPayload = {
  id: number;
  tone: "success" | "error" | "info";
  title: string;
  description?: string;
  imageUrl?: string | null;
  actionLabel?: string;
  actionHref?: string;
};

type CartSnapshot = {
  items?: Array<{ quantity?: number | null }>;
};

type CartUiState = {
  itemCount: number;
  bumpTick: number;
  toast: CartToastPayload | null;
  setItemCount: (count: number, bump?: boolean) => void;
  applyCartSnapshot: (
    snapshot: CartSnapshot | null | undefined,
    bump?: boolean,
  ) => void;
  clearCartCount: () => void;
  showToast: (payload: Omit<CartToastPayload, "id">) => void;
  dismissToast: () => void;
};

let nextToastId = 1;
let dismissTimer: ReturnType<typeof setTimeout> | null = null;

function countDistinctCartItems(
  snapshot: CartSnapshot | null | undefined,
): number {
  if (!snapshot || !Array.isArray(snapshot.items)) {
    return 0;
  }
  return snapshot.items.filter((item) => {
    const qty = Number(item?.quantity ?? 1);
    return Number.isFinite(qty) && qty > 0;
  }).length;
}

export const useCartUiStore = create<CartUiState>((set) => ({
  itemCount: 0,
  bumpTick: 0,
  toast: null,
  setItemCount: (count, bump = false) =>
    set((state) => ({
      itemCount: Number.isFinite(count) && count > 0 ? Math.round(count) : 0,
      bumpTick: bump ? state.bumpTick + 1 : state.bumpTick,
    })),
  applyCartSnapshot: (snapshot, bump = false) =>
    set((state) => ({
      itemCount: countDistinctCartItems(snapshot),
      bumpTick: bump ? state.bumpTick + 1 : state.bumpTick,
    })),
  clearCartCount: () => set({ itemCount: 0 }),
  showToast: (payload) => {
    if (dismissTimer) {
      clearTimeout(dismissTimer);
      dismissTimer = null;
    }
    const id = nextToastId++;
    set({ toast: { ...payload, id } });
    if (typeof window !== "undefined") {
      dismissTimer = setTimeout(() => {
        set((state) => (state.toast?.id === id ? { toast: null } : state));
        dismissTimer = null;
      }, 4200);
    }
  },
  dismissToast: () => {
    if (dismissTimer) {
      clearTimeout(dismissTimer);
      dismissTimer = null;
    }
    set({ toast: null });
  },
}));
