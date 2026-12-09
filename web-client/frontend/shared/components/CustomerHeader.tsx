"use client";

import type { FormEvent, ReactNode } from "react";
import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ScanLine, Search, ShoppingCart } from "lucide-react";
import { useAuthStore } from "@/lib/stores/authStore";
import { useCartUiStore } from "@/lib/stores/cartUiStore";
import { storeFetch } from "@/lib/stores/store-fetch";
import { useSelectedStoreId } from "@/lib/stores/use-selected-store";
import NavigationBar from "../../dashboard/components/NavigationBar";
import StoreSelector from "../../stores/StoreSelector";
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
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const userId = useAuthStore((state) => state.user?.user_id ?? null);
  const storeId = useSelectedStoreId();
  const itemCount = useCartUiStore((state) => state.itemCount);
  const bumpTick = useCartUiStore((state) => state.bumpTick);
  const applyCartSnapshot = useCartUiStore((state) => state.applyCartSnapshot);
  const clearCartCount = useCartUiStore((state) => state.clearCartCount);

  useEffect(() => {
    if (!isAuthenticated || !userId || !storeId) {
      clearCartCount();
      return;
    }

    const controller = new AbortController();
    void storeFetch(`/api/cart?userId=${encodeURIComponent(userId)}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as {
          items?: Array<{ quantity?: number }>;
        };
      })
      .then((cart) => {
        if (!controller.signal.aborted && cart) {
          applyCartSnapshot(cart, false);
        }
      })
      .catch(() => {
        // Silent sync: keep current badge state on transient network failure.
      });

    return () => controller.abort();
  }, [isAuthenticated, userId, storeId, applyCartSnapshot, clearCartCount]);

  const badgeText = itemCount > 99 ? "99+" : String(itemCount);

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
        <div className={styles.storePicker}><StoreSelector /></div>
        <div className={styles.search}>{search ?? <ProductSearch />}</div>
        <Link
          href="/cart"
          className={`${styles.cartLink}${isCartPage ? ` ${styles.cartLinkActive}` : ""}`}
          aria-current={isCartPage ? "page" : undefined}
          aria-label={itemCount > 0 ? `Giỏ hàng (${itemCount} sản phẩm)` : "Giỏ hàng"}
        >
          <ShoppingCart size={20} aria-hidden="true" />
          <span className={styles.cartLabel}>Giỏ hàng</span>
          {itemCount > 0 ? (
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
