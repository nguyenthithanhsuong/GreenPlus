"use client";

import { storeFetch } from "@/lib/stores/store-fetch";
import {
  selectedStoreId,
  STORE_CHANGE_EVENT,
} from "@/lib/stores/store-selection";
import { getSafeInternalHref } from "../../shared/safe-internal-href";
import { useEffect, useMemo, useState } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import { useCartUiStore } from "@/lib/stores/cartUiStore";
import { useQuickCheckoutStore } from "@/lib/stores/quickCheckoutStore";
import CustomerHeader from "../../shared/components/CustomerHeader";
import StorefrontProductCard, {
  computeDiscountedPrice,
  pickBestCheckoutPromotion,
  type ProductPromotionSummary,
} from "../../shared/components/StorefrontProductCard";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import ui from "../../shared/storefront.module.css";
import catalog from "../../shared/catalog.module.css";
import { useAuthStore } from "@/lib/stores/authStore";

type ProductItem = {
  productId: string;
  name: string;
  unit?: string | null;
  description?: string | null;
  imageUrl: string | null;
  categoryId: string | null;
  categoryName: string | null;
  certification: string | null;
  price: number | null;
  isAvailable: boolean;
  availableQuantity: number;
  nearestExpireDate?: string | null;
  canPurchase: boolean;
  ratingAverage?: number | null;
  reviewCount?: number;
  createdAt: string;
};

type ActivePromotion = ProductPromotionSummary & {
  product_id: string;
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
  const [storeRevision, setStoreRevision] = useState(0);
  const [cartActionLoading, setCartActionLoading] = useState(false);
  const [promotions, setPromotions] = useState<ActivePromotion[]>([]);
  const applyCartSnapshot = useCartUiStore((state) => state.applyCartSnapshot);
  const showToast = useCartUiStore((state) => state.showToast);
  const openQuickCheckout = useQuickCheckoutStore(
    (state) => state.openQuickCheckout,
  );

  useEffect(() => {
    const refresh = () => setStoreRevision((current) => current + 1);
    window.addEventListener(STORE_CHANGE_EVENT, refresh);
    return () => window.removeEventListener(STORE_CHANGE_EVENT, refresh);
  }, []);

  useEffect(() => {
    const store = selectedStoreId();
    if (!store) return;
    const controller = new AbortController();
    void fetch(`/api/promotions?storeId=${encodeURIComponent(store)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) return { items: [] };
        return (await response.json()) as { items?: ActivePromotion[] };
      })
      .then((result) => {
        if (!controller.signal.aborted) {
          setPromotions(result.items ?? []);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setPromotions([]);
      });
    return () => controller.abort();
  }, [storeRevision]);

  const promotionByProductId = useMemo(() => {
    const grouped = new Map<string, ActivePromotion[]>();
    for (const promo of promotions) {
      const list = grouped.get(promo.product_id) ?? [];
      list.push(promo);
      grouped.set(promo.product_id, list);
    }
    const map = new Map<string, ActivePromotion>();
    grouped.forEach((list, productId) => {
      const best = pickBestCheckoutPromotion(list);
      if (best) map.set(productId, best);
    });
    return map;
  }, [promotions]);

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
        const data = (await response.json()) as
          ProductsResponse | { error?: string };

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

  const handleBuyNow = (product: ProductItem) => {
    if (!isAuthenticated || !authUser?.user_id) {
      showToast({
        tone: "error",
        title: "Cần đăng nhập",
        description: "Vui lòng đăng nhập để mua nhanh sản phẩm này.",
        actionLabel: "Đăng nhập",
        actionHref: "/login",
      });
      return;
    }
    if (!product.canPurchase || product.price === null || product.price <= 0) {
      return;
    }
    const promo = promotionByProductId.get(product.productId);
    const discounted = computeDiscountedPrice(product.price, promo);
    openQuickCheckout({
      productId: product.productId,
      name: product.name,
      unit: product.unit ?? null,
      imageUrl: product.imageUrl,
      unitPrice: discounted ?? product.price,
      originalPrice: discounted !== null ? product.price : null,
      discountPercent:
        discounted !== null && promo?.discount_type === "percentage"
          ? promo.discount_value
          : null,
      maxQuantity: Math.max(1, product.availableQuantity || 1),
      initialQuantity: 1,
    });
  };

  const handleAddToCart = async (productId: string): Promise<boolean> => {
    if (!isAuthenticated || !authUser?.user_id) {
      showToast({
        tone: "error",
        title: "Cần đăng nhập",
        description: "Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng.",
        actionLabel: "Đăng nhập",
        actionHref: "/login",
      });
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

      const data = (await response.json()) as {
        error?: string;
        items?: Array<{ quantity?: number }>;
      };
      if (!response.ok) {
        throw new Error(data.error || "Không thể thêm sản phẩm vào giỏ hàng.");
      }

      applyCartSnapshot(data, true);
      const product = products.find((p) => p.productId === productId);
      const productName = product?.name || "sản phẩm";
      const unit = product?.unit?.trim();
      showToast({
        tone: "success",
        title: "Đã thêm vào giỏ hàng",
        description: `1${unit ? ` ${unit}` : ""} ${productName}`,
        imageUrl: product?.imageUrl ?? null,
        actionLabel: "Xem giỏ hàng",
        actionHref: "/cart",
      });
      return true;
    } catch (requestError) {
      const errorMsg =
        requestError instanceof Error
          ? requestError.message
          : "Không thể thêm sản phẩm vào giỏ hàng.";
      showToast({
        tone: "error",
        title: "Không thể thêm vào giỏ",
        description: errorMsg,
      });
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
    <div className={`${ui.page} ${catalog.page}`} data-gp-storefront-catalog>
      <div className={`${ui.shell} ${catalog.shell}`}>
        <CustomerHeader
          search={
            <section className={ui.searchRow} aria-label="Tìm sản phẩm">
              <div className={ui.searchBox}>
                <Search size={20} aria-hidden="true" />
                <input
                  value={searchValue}
                  onChange={(event) => setSearchValue(event.target.value)}
                  placeholder="Tìm kiếm sản phẩm..."
                  aria-label="Tìm kiếm sản phẩm"
                />
              </div>
            </section>
          }
        />

        <StorefrontPageHeader
          title={resolvedCategoryName}
          backHref={safeParentHref}
          backLabel="Quay lại"
        />

        <main className={`${ui.main} ${catalog.main}`}>
          <div className={catalog.results}>
            <h2>
              {searchValue.trim() ? "Kết quả tìm kiếm" : "Danh sách sản phẩm"}
            </h2>
            <div className={catalog.resultsActions}>
              {!loading && !error && (
                <span className={catalog.count}>
                  {products.length} sản phẩm
                </span>
              )}
              <button
                type="button"
                className={`${ui.sortButton} ${catalog.sortButton}`}
                onClick={handleCycleSort}
                aria-label={`Đổi kiểu sắp xếp: ${sortLabel}`}
              >
                <span>{sortLabel}</span>
                <SlidersHorizontal size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          {loading && (
            <div
              className={`${ui.productGrid} ${catalog.products}`}
              aria-busy="true"
              aria-label="Đang tải sản phẩm"
            >
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className={ui.skeletonCard}>
                  <div className={`${ui.skeletonMedia} ${ui.shimmer}`} />
                  <div className={`${ui.skeletonLine} ${ui.shimmer}`} />
                  <div
                    className={`${ui.skeletonLine} ${ui.skeletonLineShort} ${ui.shimmer}`}
                  />
                </div>
              ))}
            </div>
          )}
          {!loading && error && (
            <p
              className={`${ui.state} ${catalog.state} ${ui.error}`}
              role="alert"
            >
              {error}
            </p>
          )}
          {!loading && !error && products.length === 0 && (
            <p className={`${ui.state} ${catalog.state}`}>
              {categoryId === "all"
                ? "Chưa có sản phẩm nào."
                : "Danh mục này chưa có sản phẩm."}
            </p>
          )}

          {!loading && !error && products.length > 0 && (
            <div className={`${ui.productGrid} ${catalog.products}`}>
              {products.map((product, idx) => (
                <StorefrontProductCard
                  key={product.productId}
                  product={product}
                  promotion={promotionByProductId.get(product.productId)}
                  index={idx}
                  href={`/product-detail/${encodeURIComponent(product.productId)}?backTo=${encodeURIComponent(productListHref)}`}
                  pending={cartActionLoading}
                  onAdd={() => handleAddToCart(product.productId)}
                  onBuyNow={() => handleBuyNow(product)}
                />
              ))}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
