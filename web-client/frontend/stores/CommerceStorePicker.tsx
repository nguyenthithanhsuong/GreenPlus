"use client";

import StoreSelector from "./StoreSelector";
import Link from "next/link";
import CommerceStoreSelector from "./CommerceStoreSelector";
import { commerceScope } from "@/lib/stores/commerce-selection";
import { useCustomerLocation } from "../shared/useCustomerLocation";
import { useCurrentStore } from "./useCurrentStore";
import { useSelectedStoreId } from "@/lib/stores/use-selected-store";
import { useContext } from "react";
import { CustomerShellContext } from "../shared/customer-shell-context";

/** Reusable mobile-first store switcher for cart, checkout and order history. */
export default function CommerceStorePicker() {
  const scope = commerceScope(useCustomerLocation());
  return scope ? <CommerceNotice /> : <ShoppingNotice />;
}

function CommerceNotice() {
  const inShell = useContext(CustomerShellContext);
  const { storeId, summary, stores, loading } = useCurrentStore();
  if (inShell && (storeId || loading)) return null;
  return <div className="mx-4 mt-3 rounded-2xl border border-[var(--gp-outline)] bg-[var(--gp-surface)] px-3 py-3 text-[var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-size-12)" }}>
    {!inShell && <CommerceStoreSelector />}
    {!loading && !storeId && <p role="status">
      {stores.isError ? "Chưa tải được danh sách cửa hàng." : summary.isError ? "Chưa tải được hoạt động mua sắm." : "Bạn chưa có giỏ hàng hoặc lịch sử đặt hàng tại cửa hàng nào."}
      {(stores.isError || summary.isError) ? <button className="ml-2 text-[var(--gp-accent-text)] underline" type="button" onClick={() => { void stores.refetch(); void summary.refetch(); }}>Thử lại</button> : <Link className="ml-2 text-[var(--gp-accent-text)] underline" href="/dashboard">Tiếp tục mua sắm</Link>}
    </p>}
  </div>;
}

function ShoppingNotice() {
  const storeId = useSelectedStoreId();
  const inCustomerShell = useContext(CustomerShellContext);
  if (inCustomerShell && storeId) return null;
  return (
    <div className="mx-4 mt-3 rounded-2xl border border-emerald-100 bg-emerald-50/90 px-3 py-2">
      {!inCustomerShell && <StoreSelector />}
      {!storeId && (
        <p
          role="status"
          className="px-2 pb-1 text-center text-xs text-amber-800" style={{ fontSize: "var(--gp-customer-type-size-12)" }}
        >
          Vui lòng chọn cửa hàng để xem giỏ hàng và đơn hàng của cửa hàng đó.
        </p>
      )}
    </div>
  );
}
