"use client";

import type { FormEvent, ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ScanLine, Search, ShoppingCart } from "lucide-react";
import { useCartUiStore } from "@/lib/stores/cartUiStore";
import { useCustomerCommerceSummary } from "../../stores/useCustomerCommerceSummary";
import NavigationBar from "../../dashboard/components/NavigationBar";
import StoreSelector from "../../stores/StoreSelector";
import CommerceStoreSelector from "../../stores/CommerceStoreSelector";
import { commerceScope } from "@/lib/stores/commerce-selection";
import { useCustomerLocation } from "../useCustomerLocation";
import ui from "../storefront.module.css";
import styles from "../customer-shell.module.css";

function ProductSearch() {
  const router = useRouter();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const keyword = String(new FormData(event.currentTarget).get("keyword") ?? "").trim();
    const query = new URLSearchParams({ name: "Tất cả", backTo: "/dashboard", sort: "newest" });
    if (keyword) query.set("keyword", keyword);
    router.push(`/category-products/all?${query.toString()}`);
  }

  return (
    <form className={ui.searchRow} onSubmit={submit} role="search" aria-label="Tìm sản phẩm">
      <div className={ui.searchBox}>
        <Search size={20} aria-hidden="true" />
        <input name="keyword" type="search" placeholder="Tìm rau, trái cây, thực phẩm…" aria-label="Tìm kiếm sản phẩm" />
      </div>
      <button type="submit" className={ui.searchButton} aria-label="Tìm kiếm">
        <Search size={20} aria-hidden="true" />
      </button>
    </form>
  );
}

/** All Customer destinations use the same brand, store picker and navigation. */
export default function CustomerHeader({ search }: { search?: ReactNode }) {
  const pathname = usePathname();
  const scope = commerceScope(useCustomerLocation());
  const isCartPage = pathname === "/cart";
  const showMobileSearch =
    pathname === "/dashboard" ||
    pathname === "/category" ||
    pathname.startsWith("/category-products");
  const hideMobileNavOnFlow =
    isCartPage ||
    pathname.startsWith("/orders/") ||
    pathname.startsWith("/product-detail/") ||
    pathname.startsWith("/green-creators/") ||
    pathname === "/green-upload";
  const bumpTick = useCartUiStore((state) => state.bumpTick);
  const summary = useCustomerCommerceSummary();
  const itemCount = summary.signedIn ? summary.data?.totals.cartItemCount ?? null : 0;
  const badgeText = itemCount === null ? (summary.isError ? "!" : "…") : itemCount > 99 ? "99+" : String(itemCount);
  const cartLabel = itemCount === null
    ? summary.isError ? "Giỏ hàng — chưa tải được tổng mặt hàng" : "Giỏ hàng — đang tải tổng mặt hàng"
    : `Giỏ hàng — ${itemCount} mặt hàng tại tất cả cửa hàng${summary.isError ? " (chưa cập nhật được số mới nhất)" : ""}`;

  return (
    <header
      className={`${styles.header}${!showMobileSearch ? ` ${styles.headerCompactMobile}` : ""}${hideMobileNavOnFlow ? ` ${styles.headerHideMobileNav}` : ""}`}
      data-gp-customer-header
    >
      <div className={styles.topRow}>
        <Link href="/dashboard" className={styles.brand} aria-label="GreenPlus - Trang chủ">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/favicon.ico" width={36} height={36} alt="" className={styles.logo} />
          <span>GreenPlus</span>
        </Link>
        <div className={styles.storePicker}>{scope ? <CommerceStoreSelector /> : <StoreSelector />}</div>
        <div className={styles.search}>{search ?? <ProductSearch />}</div>
        <Link
          href="/cart"
          className={`${styles.cartLink}${isCartPage ? ` ${styles.cartLinkActive}` : ""}`}
          aria-current={isCartPage ? "page" : undefined}
          aria-label={cartLabel}
          title={cartLabel}
          aria-busy={summary.loading}
        >
          <ShoppingCart size={20} aria-hidden="true" />
          <span className={styles.cartLabel}>Giỏ hàng</span>
          {itemCount === null || itemCount > 0 ? (
            <span
              key={bumpTick}
              className={styles.cartBadge}
              aria-hidden="true"
            >
              {badgeText}
            </span>
          ) : null}
        </Link>
      </div>
      <div className={styles.secondaryRow}>
        <NavigationBar placement="header" className={styles.navigation} />
        <Link href="/profile/scan-batch" className={styles.qrLink}>
          <ScanLine size={18} aria-hidden="true" />Truy xuất QR
        </Link>
      </div>
    </header>
  );
}
