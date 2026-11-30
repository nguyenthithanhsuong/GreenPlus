"use client";

import { storeFetch } from "@/lib/stores/store-fetch";
import { STORE_CHANGE_EVENT } from "@/lib/stores/store-selection";
import StoreSelector from "../../stores/StoreSelector";
import { getSafeInternalHref } from "../../shared/safe-internal-href";
import Link from "next/link";
import React, { useEffect, useMemo, useState } from "react";
import NavigationBar from "../../dashboard/components/NavigationBar";
import { useAuthStore } from "@/lib/stores/authStore";
import {
  SCREEN_BACKGROUND_GRADIENT,
  SCREEN_CONTENT_PADDING_X,
  SCREEN_HEADER_PADDING_X,
  SCREEN_MAX_WIDTH_PX,
  SCREEN_SIDE_PADDING_PX,
} from "../../shared/screen.styles";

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

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    background: SCREEN_BACKGROUND_GRADIENT,
    padding: `0 ${SCREEN_SIDE_PADDING_PX}`,
  },
  container: {
    width: "100%",
    maxWidth: SCREEN_MAX_WIDTH_PX,
    minHeight: "100vh",
    background: "#FFFFFF",
    margin: "0 auto",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    boxShadow: "0px 0px 10px rgba(0,0,0,0.1)",
  },
  topNav: {
    height: "48px",
    padding: `12px ${SCREEN_HEADER_PADDING_X}`,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
  },
  topTitle: {
    margin: 0,
    color: "#1A4331",
    fontWeight: 700,
    fontSize: "20px",
    lineHeight: "24px",
  },
  iconButton: {
    width: "24px",
    height: "24px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "#1E1E1E",
  },
  mainContent: {
    flex: 1,
    padding: `12px ${SCREEN_CONTENT_PADDING_X} 120px`,
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  searchSection: {
    display: "flex",
    alignItems: "center",
    gap: "clamp(6px, 2vw, 16px)",
    width: "100%",
    minWidth: 0,
  },
  searchBox: {
    flex: "1 1 0%",
    minWidth: 0,
    minHeight: "48px",
    borderRadius: "16px",
    border: "1px solid #AAAAAA",
    background: "#F9FAFB",
    display: "flex",
    alignItems: "center",
    gap: "4px",
    padding: "0 8px",
    color: "#AAAAAA",
    boxSizing: "border-box",
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    border: "none",
    outline: "none",
    background: "transparent",
    fontSize: "16px",
    color: "#111827",
  },
  sortButton: {
    flex: "0 0 auto",
    minWidth: "112px",
    height: "48px",
    padding: "0 8px",
    borderRadius: "16px",
    border: "1px solid #51B788",
    background: "#FFFFFF",
    color: "#51B788",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    boxSizing: "border-box",
    whiteSpace: "nowrap",
  },
  sortButtonLabel: {
    fontSize: "13px",
    fontWeight: 700,
    lineHeight: "16px",
    color: "#166534",
  },
  description: {
    margin: 0,
    color: "#6B7280",
    fontSize: "14px",
    lineHeight: "20px",
  },
  productGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: "12px",
  },
  productLink: {
    color: "inherit",
    textDecoration: "none",
  },
  productCard: {
    borderRadius: "16px",
    background: "#F9FAFB",
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
    minHeight: "230px",
  },
  productImageWrap: {
    width: "100%",
    height: "112px",
    background: "#EEF4F0",
  },
  productImage: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
  },
  productContent: {
    padding: "10px",
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  },
  productName: {
    margin: 0,
    color: "#1A4331",
    fontWeight: 700,
    fontSize: "13px",
    lineHeight: "18px",
    minHeight: "36px",
  },
  productMeta: {
    margin: 0,
    color: "#1A4331",
    fontSize: "12px",
    fontWeight: 600,
    lineHeight: "16px",
  },
  statusText: {
    margin: 0,
    color: "#6B7280",
    fontSize: "12px",
    lineHeight: "16px",
  },
  priceRow: {
    marginTop: "2px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
  },
  addButton: {
    width: "36px",
    height: "36px",
    borderRadius: "999px",
    border: "none",
    background: "#51B788",
    color: "#FFFFFF",
    fontSize: "20px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    position: "relative" as const,
    zIndex: 10,
  },
  toastContainer: {
    position: "fixed" as const,
    bottom: "120px",
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: 9999,
    animation: "slideUp 0.3s ease-out",
  },
  toast: {
    background: "#51B788",
    color: "#FFFFFF",
    padding: "14px 20px",
    borderRadius: "12px",
    boxShadow: "0 4px 12px rgba(81, 183, 136, 0.3)",
    fontSize: "14px",
    fontWeight: 500,
    textAlign: "center" as const,
    minWidth: "280px",
    maxWidth: "90vw",
  },
  infoText: {
    margin: 0,
    color: "#6B7280",
    textAlign: "center",
    fontSize: "14px",
    lineHeight: "20px",
    padding: "10px 0",
  },
  errorText: {
    margin: 0,
    color: "#B91C1C",
    textAlign: "center",
    fontSize: "14px",
    lineHeight: "20px",
    padding: "10px 0",
  },
};

function formatPrice(value: number | null): string {
  if (value === null) {
    return "Liên hệ";
  }

  return `${new Intl.NumberFormat("vi-VN").format(value)} VND`;
}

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
  const [cartActionMessage, setCartActionMessage] = useState<string | null>(
    null,
  );
  const [storeRevision, setStoreRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setStoreRevision((current) => current + 1);
    window.addEventListener(STORE_CHANGE_EVENT, refresh);
    return () => window.removeEventListener(STORE_CHANGE_EVENT, refresh);
  }, []);
  const [cartActionLoading, setCartActionLoading] = useState(false);

  useEffect(() => {
    const style = document.createElement("style");
    style.innerHTML = `
      @keyframes slideUp {
        from {
          opacity: 0;
          transform: translateX(-50%) translateY(20px);
        }
        to {
          opacity: 1;
          transform: translateX(-50%) translateY(0);
        }
      }
    `;
    document.head.appendChild(style);

    return () => {
      document.head.removeChild(style);
    };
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
        if ((requestError as Error).name === "AbortError") {
          return;
        }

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

    return () => {
      controller.abort();
    };
  }, [categoryId, searchValue, sortValue, storeRevision]);

  const handleAddToCart = async (productId: string) => {
    setCartActionMessage(null);

    if (!isAuthenticated || !authUser?.user_id) {
      setCartActionMessage("Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng.");
      setTimeout(() => setCartActionMessage(null), 4000);
      return;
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
      setCartActionMessage(`Đã thêm ${productName} vào Giỏ hàng!`);
      setTimeout(() => setCartActionMessage(null), 4000);
    } catch (requestError) {
      const errorMsg =
        requestError instanceof Error
          ? requestError.message
          : "Không thể thêm sản phẩm vào giỏ hàng.";
      setCartActionMessage(errorMsg);
      setTimeout(() => setCartActionMessage(null), 4000);
    } finally {
      setCartActionLoading(false);
    }
  };

  const handleCycleSort = () => {
    setSortValue((current) => {
      if (current === "newest") {
        return "price_asc";
      }

      if (current === "price_asc") {
        return "price_desc";
      }

      if (current === "price_desc") {
        return "oldest";
      }

      return "newest";
    });
  };

  const sortLabel = useMemo(() => {
    if (sortValue === "price_asc") {
      return "Giá thấp";
    }

    if (sortValue === "price_desc") {
      return "Giá cao";
    }

    if (sortValue === "oldest") {
      return "Cũ nhất";
    }

    return "Mới nhất";
  }, [sortValue]);

  const resolvedCategoryName = useMemo(() => {
    if (categoryName && categoryName.trim().length > 0) {
      return categoryName;
    }

    if (categoryId === "all") {
      return "Tất cả";
    }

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
    <div style={styles.page}>
      <div style={styles.container}>
        <header style={styles.topNav}>
          <Link
            href={safeParentHref}
            style={styles.iconButton}
            aria-label="Quay lại Dashboard"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
              <path
                d="M15 18L9 12L15 6"
                stroke="#1E1E1E"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Link>
          <h1 style={styles.topTitle}>{resolvedCategoryName}</h1>
          <div style={{ width: "24px", height: "24px" }} />
        </header>

        <div className="px-4 pb-2">
          <StoreSelector />
        </div>
        <main style={styles.mainContent}>
          <div style={styles.searchSection}>
            <div style={styles.searchBox}>
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <circle
                  cx="11"
                  cy="11"
                  r="7"
                  stroke="#AAAAAA"
                  strokeWidth="2"
                />
                <path
                  d="m20 20-4-4"
                  stroke="#AAAAAA"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              <input
                value={searchValue}
                onChange={(event) => setSearchValue(event.target.value)}
                placeholder="Tìm kiếm"
                style={styles.searchInput}
              />
            </div>

            <button
              type="button"
              style={styles.sortButton}
              onClick={handleCycleSort}
              aria-label={`Đổi kiểu sắp xếp: ${sortLabel}`}
            >
              <span style={styles.sortButtonLabel}>{sortLabel}</span>
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M4 6h16M7 12h10M10 18h4"
                  stroke="#51B788"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>

          <p style={styles.description}>
            Danh sách sản phẩm thuộc danh mục đã chọn.
          </p>

          {loading && <p style={styles.infoText}>Đang tải sản phẩm...</p>}
          {!loading && error && <p style={styles.errorText}>{error}</p>}
          {!loading && !error && products.length === 0 && (
            <p style={styles.infoText}>
              {categoryId === "all"
                ? "Chưa có sản phẩm nào."
                : "Danh mục này chưa có sản phẩm."}
            </p>
          )}

          {!loading && !error && products.length > 0 && (
            <div style={styles.productGrid}>
              {products.map((product) => (
                <div
                  key={product.productId}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    position: "relative",
                  }}
                >
                  <Link
                    href={`/product-detail/${encodeURIComponent(product.productId)}?backTo=${encodeURIComponent(productListHref)}`}
                    style={styles.productLink}
                  >
                    <article style={styles.productCard}>
                      <div style={styles.productImageWrap}>
                        <img
                          src={
                            product.imageUrl ??
                            "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=500&q=80"
                          }
                          alt={product.name}
                          style={styles.productImage}
                        />
                      </div>
                      <div style={styles.productContent}>
                        <p style={styles.productName}>{product.name}</p>
                        <p style={styles.productMeta}>
                          {product.categoryName ?? "Sản phẩm"}
                        </p>
                        <p style={styles.statusText}>
                          {product.isAvailable
                            ? product.canPurchase
                              ? `Còn ${product.availableQuantity}`
                              : `Còn ${product.availableQuantity} · Chưa có giá`
                            : "Tạm hết hàng"}
                        </p>
                        <div style={styles.priceRow}>
                          <p
                            style={{
                              ...styles.productMeta,
                              margin: 0,
                              fontWeight: 700,
                            }}
                          >
                            {formatPrice(product.price)}
                          </p>
                        </div>
                      </div>
                    </article>
                  </Link>
                  <button
                    type="button"
                    aria-label={`Thêm ${product.name}`}
                    title={
                      product.isAvailable && !product.canPurchase
                        ? "Sản phẩm có tồn kho nhưng chưa có giá bán"
                        : undefined
                    }
                    disabled={!product.canPurchase || cartActionLoading}
                    style={{
                      ...styles.addButton,
                      alignSelf: "flex-end",
                      marginTop: "-42px",
                      marginRight: "8px",
                      opacity: product.canPurchase ? 1 : 0.45,
                      cursor: product.canPurchase ? "pointer" : "not-allowed",
                    }}
                    onClick={() => void handleAddToCart(product.productId)}
                  >
                    +
                  </button>
                </div>
              ))}
            </div>
          )}
        </main>

        <NavigationBar />

        {cartActionMessage && (
          <div style={styles.toastContainer}>
            <div style={styles.toast}>{cartActionMessage}</div>
          </div>
        )}
      </div>
    </div>
  );
}
