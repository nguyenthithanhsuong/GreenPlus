export const CUSTOMER_COMMERCE_SUMMARY_KEY = "customer-commerce-summary";

export type StoreCommerceSummary = {
  storeId: string;
  cartItemCount: number;
  activeOrderCount: number;
  hasOrderHistory: boolean;
};

export type CustomerCommerceSummary = {
  userId: string;
  stores: StoreCommerceSummary[];
  totals: {
    cartItemCount: number;
    activeOrderCount: number;
  };
};
