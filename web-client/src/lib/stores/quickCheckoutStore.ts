import { create } from "zustand";

export type QuickCheckoutItem = {
  productId: string;
  name: string;
  unit?: string | null;
  imageUrl?: string | null;
  unitPrice: number;
  originalPrice?: number | null;
  discountPercent?: number | null;
  maxQuantity: number;
  initialQuantity?: number;
};

type QuickCheckoutState = {
  item: QuickCheckoutItem | null;
  openQuickCheckout: (item: QuickCheckoutItem) => void;
  closeQuickCheckout: () => void;
};

export const useQuickCheckoutStore = create<QuickCheckoutState>((set) => ({
  item: null,
  openQuickCheckout: (item) => set({ item }),
  closeQuickCheckout: () => set({ item: null }),
}));
