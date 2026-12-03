"use client";

import { storeFetch } from "@/lib/stores/store-fetch";
import { STORE_CHANGE_EVENT } from "@/lib/stores/store-selection";
import StoreSelector from "../../stores/StoreSelector";
import { getSafeInternalHref } from "../../shared/safe-internal-href";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronLeft, CircleAlert, Search, SlidersHorizontal } from "lucide-react";
import NavigationBar from "../../dashboard/components/NavigationBar";
import StorefrontProductCard from "../../shared/components/StorefrontProductCard";
import ui from "../../shared/storefront.module.css";
import { useAuthStore } from "@/lib/stores/authStore";

type ProductItem = {
  productId: string;
  name: string;
  imageUrl: string | null;
  categoryId: string | null;
  categoryName: string | null;
  certification: string | null;
  price: number | null;
  isAvailable: boolean;
  availableQuantity: number;
  canPurchase: boolean;
  createdAt: string;
};

type ProductsResponse = {
  page: number;
  limit: number;
  total: number;
  items: ProductItem[];
};

type CategoryProductsProps = {
  categoryId: string;
  categoryName?: string;
  backHref?: string;
  initialKeyword?: string;
  initialSort?: string;
};

type ProductSort = "newest" | "price_asc" | "price_desc" | "oldest";

export default function CategoryProducts({
  categoryId,
  categoryName,
  backHref,
  initialKeyword,
  initialSort,
}: CategoryProductsProps) {
  const { isAuthenticated, user: authUser } = useAuthStore();
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchValue, setSearchValue] = useState(initialKeyword ?? "");
  const [sortValue, setSortValue] = useState<ProductSort>(() => {
    if (
      initialSort === "price_asc" ||
      initialSort === "price_desc" ||
      initialSort === "oldest"
    ) {
      return initialSort;
    }

    return "newest";
  });
  const [cartActionMessage, setCartActionMessage] = useState<string | null>(null);
  const [cartActionSucceeded, setCartActionSucceeded] = useState(false);
  const [storeRevision, setStoreRevision] = useState(0);
  const [cartActionLoading, setCartActionLoading] = useState(false);

  useEffect(() => {
    const refresh = () => setStoreRevision((current) => current + 1);
    window.addEventListener(STORE_CHANGE_EVENT, refresh);
    return () => window.removeEventListener(STORE_CHANGE_EVENT, refresh);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    const loadProducts = async () => {
      setLoading(true);
      setError(null);

      try {
        const query = new URLSearchParams();
        query.set("sort", sortValue);
        query.set("limit", "40");
        if (categoryId !== "all") {
          query.set("categoryId", categoryId);
        }
        if (searchValue.trim()) {
          query.set("keyword", searchValue.trim());
        }

        const response = await storeFetch(`/api/products?${query.toString()}`, {
          signal: controller.signal,
        });
        const data = (await response.json()) as ProductsResponse | { error?: string };

        if (!response.ok) {
          const message =
            typeof data === "object" && data && "error" in data
              ? String(data.error ?? "")
              : "";
          throw new Error(message || "Không thể tải sản phẩm.");
        }

        setProducts((data as ProductsResponse).items ?? []);
      } catch (requestError) {
        if ((requestError as Error).name === "AbortError") return;

        setProducts([]);
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Không thể tải sản phẩm.",
        );
      } finally {
        setLoading(false);
      }
    };

    void loadProducts();
    return () => controller.abort();
  }, [categoryId, searchValue, sortValue, storeRevision]);

  const handleAddToCart = async (productId: string): Promise<boolean> => {
    setCartActionMessage(null);
    setCartActionSucceeded(false);

    if (!isAuthenticated || !authUser?.user_id) {
      setCartActionMessage("Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng.");
      setTimeout(() => setCartActionMessage(null), 4000);
      return false;
    }

    setCartActionLoading(true);
    try {
      const response = await storeFetch("/api/cart", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userId: authUser.user_id,
          productId,
          quantity: 1,
        }),
      });

      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error || "Không thể thêm sản phẩm vào giỏ hàng.");
      }

      const product = products.find((p) => p.productId === productId);
      const productName = product?.name || "sản phẩm";
      setCartActionSucceeded(true);
      setCartActionMessage(`Đã thêm ${productName} vào Giỏ hàng!`);
      setTimeout(() => setCartActionMessage(null), 4000);
      return true;
    } catch (requestError) {
      const errorMsg =
        requestError instanceof Error
          ? requestError.message
          : "Không thể thêm sản phẩm vào giỏ hàng.";
      setCartActionMessage(errorMsg);
      setTimeout(() => setCartActionMessage(null), 4000);
      return false;
    } finally {
      setCartActionLoading(false);
    }
  };

  const handleCycleSort = () => {
    setSortValue((current) => {
      if (current === "newest") return "price_asc";
      if (current === "price_asc") return "price_desc";
      if (current === "price_desc") return "oldest";
      return "newest";
    });
  };

  const sortLabel = useMemo(() => {
    if (sortValue === "price_asc") return "Giá thấp";
    if (sortValue === "price_desc") return "Giá cao";
    if (sortValue === "oldest") return "Cũ nhất";
    return "Mới nhất";
  }, [sortValue]);

  const resolvedCategoryName = useMemo(() => {
    if (categoryName && categoryName.trim().length > 0) return categoryName;
    if (categoryId === "all") return "Tất cả";
    return products[0]?.categoryName ?? "Sản phẩm theo danh mục";
  }, [categoryId, categoryName, products]);

  const safeParentHref = getSafeInternalHref(backHref, "/dashboard");
  const productListHref = useMemo(() => {
    const query = new URLSearchParams();
    query.set("name", categoryName ?? resolvedCategoryName);
    query.set("backTo", safeParentHref);

    if (searchValue.trim()) {
      query.set("keyword", searchValue.trim());
    }

    query.set("sort", sortValue);

    return `/category-products/${encodeURIComponent(categoryId)}?${query.toString()}`;
  }, [
    categoryId,
    categoryName,
    resolvedCategoryName,
    safeParentHref,
    searchValue,
    sortValue,
  ]);

  return (
    <div className={ui.page}>
      <div className={ui.shell}>
        <header className={ui.listHeader}>
          <Link
            href={safeParentHref}
            className={ui.backButton}
            aria-label="Quay lại Dashboard"
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </Link>
          <h1>{resolvedCategoryName}</h1>
        </header>

        <div className={ui.storePicker}>
          <StoreSelector />
        </div>

        <main className={ui.main}>
          <div className={ui.searchRow}>
            <div className={ui.searchBox}>
              <Search size={20} aria-hidden="true" />
              <input
                value={searchValue}
                onChange={(event) => setSearchValue(event.target.value)}
                placeholder="Tìm kiếm sản phẩm..."
                aria-label="Tìm kiếm sản phẩm"
              />
            </div>

            <button
              type="button"
              className={ui.sortButton}
              onClick={handleCycleSort}
              aria-label={`Đổi kiểu sắp xếp: ${sortLabel}`}
            >
              <span>{sortLabel}</span>
              <SlidersHorizontal size={16} aria-hidden="true" />
            </button>
          </div>

          <p className={ui.hint}>
            Danh sách sản phẩm thuộc danh mục đã chọn.
          </p>

          {loading && (
            <div className={ui.productGrid} aria-busy="true" aria-label="Đang tải sản phẩm">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className={ui.skeletonCard}>
                  <div className={`${ui.skeletonMedia} ${ui.shimmer}`} />
                  <div className={`${ui.skeletonLine} ${ui.shimmer}`} />
                  <div className={`${ui.skeletonLine} ${ui.skeletonLineShort} ${ui.shimmer}`} />
                </div>
              ))}
            </div>
          )}
          {!loading && error && <p className={`${ui.state} ${ui.error}`}>{error}</p>}
          {!loading && !error && products.length === 0 && (
            <p className={ui.state}>
              {categoryId === "all"
                ? "Chưa có sản phẩm nào."
                : "Danh mục này chưa có sản phẩm."}
            </p>
          )}

          {!loading && !error && products.length > 0 && (
            <div className={ui.productGrid}>
              {products.map((product, idx) => (
                <StorefrontProductCard
                  key={product.productId}
                  product={product}
                  index={idx}
                  href={`/product-detail/${encodeURIComponent(product.productId)}?backTo=${encodeURIComponent(productListHref)}`}
                  pending={cartActionLoading}
                  onAdd={() => handleAddToCart(product.productId)}
                />
              ))}
            </div>
          )}
        </main>

        <NavigationBar />

        {cartActionMessage && (
          <div className={ui.toastWrap} role="status" aria-live="polite">
            <div className={`${ui.toast}${cartActionSucceeded ? "" : ` ${ui.toastError}`}`}>
              {cartActionSucceeded ? <CheckCircle2 size={18} aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}
              <span>{cartActionMessage}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
