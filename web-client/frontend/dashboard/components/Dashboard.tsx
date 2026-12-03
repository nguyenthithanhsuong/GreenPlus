"use client";

import StoreSelector from "../../stores/StoreSelector";
import { STORE_CHANGE_EVENT, selectedStoreId } from "@/lib/stores/store-selection";
import { storeFetch } from "@/lib/stores/store-fetch";
import Link from "next/link";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import NavigationBar from "./NavigationBar";
import StorefrontProductCard, { StorefrontArt } from "../../shared/components/StorefrontProductCard";
import ui from "../../shared/storefront.module.css";
import { ArrowRight, CheckCircle2, CircleAlert, Search, Sprout } from "lucide-react";
import { useAuthStore } from "@/lib/stores/authStore";

type CategoryItem = {
  categoryId: string;
  name: string;
  imageUrl: string | null;
};

type CategoriesResponse = {
  total: number;
  items: CategoryItem[];
};

type ProductItem = {
  productId: string;
  name: string;
  imageUrl: string | null;
  categoryId: string | null;
  categoryName: string | null;
  price: number | null;
  isAvailable: boolean;
  availableQuantity: number;
  canPurchase: boolean;
};

type ActivePromotion = {
  id: string;
  product_id: string;
  product_name: string;
  discount_type: string;
  discount_value: number;
  image_url: string | null;
  end_at: string;
};

type ProductsResponse = {
  page: number;
  limit: number;
  total: number;
  items: ProductItem[];
};

const Dashboard = () => {
  const router = useRouter();
  const { isAuthenticated, user: authUser } = useAuthStore();
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [brokenImageIds, setBrokenImageIds] = useState<Record<string, boolean>>({});
  const [promotions, setPromotions] = useState<ActivePromotion[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [categoryColumns, setCategoryColumns] = useState(4);
  const [searchValue, setSearchValue] = useState("");
  const [cartActionMessage, setCartActionMessage] = useState<string | null>(null);
  const [cartActionSucceeded, setCartActionSucceeded] = useState(false);
  const [cartActionLoading, setCartActionLoading] = useState(false);

  const [storeRevision, setStoreRevision] = useState(0);
  useEffect(() => {
    const changed = () => setStoreRevision((n) => n + 1);
    window.addEventListener(STORE_CHANGE_EVENT, changed);
    return () => window.removeEventListener(STORE_CHANGE_EVENT, changed);
  }, []);

  useEffect(() => {
    const store = selectedStoreId();
    if (!store) { setPromotions([]); return; }
    const controller = new AbortController();
    void fetch(`/api/promotions?storeId=${encodeURIComponent(store)}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Khuyến mãi chưa sẵn sàng");
        return response.json() as Promise<{ items?: ActivePromotion[] }>;
      })
      .then(result => { if (!controller.signal.aborted) setPromotions(result.items ?? []); })
      .catch(() => { if (!controller.signal.aborted) setPromotions([]); });
    return () => controller.abort();
  }, [storeRevision]);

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

  useEffect(() => {
    const resolveColumns = () => {
      const width = window.innerWidth;
      if (width >= 1024) {
        setCategoryColumns(6);
        return;
      }
      if (width <= 330) {
        setCategoryColumns(2);
        return;
      }
      if (width <= 370) {
        setCategoryColumns(3);
        return;
      }
      setCategoryColumns(4);
    };

    resolveColumns();
    window.addEventListener("resize", resolveColumns);
    return () => window.removeEventListener("resize", resolveColumns);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    const loadCategories = async () => {
      setLoadingCategories(true);
      setCategoryError(null);

      try {
        const response = await storeFetch("/api/categories?sort=name_asc", {
          signal: controller.signal,
        });
        const data = (await response.json()) as CategoriesResponse | { error?: string };

        if (!response.ok) {
          const message =
            typeof data === "object" && data && "error" in data
              ? String(data.error ?? "")
              : "";
          throw new Error(message || "Không thể tải danh mục.");
        }

        setCategories((data as CategoriesResponse).items ?? []);
      } catch (requestError) {
        if ((requestError as Error).name === "AbortError") return;

        setCategories([]);
        setCategoryError(
          requestError instanceof Error
            ? requestError.message
            : "Không thể tải danh mục.",
        );
      } finally {
        setLoadingCategories(false);
      }
    };

    void loadCategories();
    return () => controller.abort();
  }, [storeRevision]);

  useEffect(() => {
    const controller = new AbortController();

    const loadProducts = async () => {
      setLoadingProducts(true);
      setProductsError(null);

      try {
        const query = new URLSearchParams();
        query.set("sort", "newest");
        query.set("limit", "8");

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
        setProductsError(
          requestError instanceof Error
            ? requestError.message
            : "Không thể tải sản phẩm.",
        );
      } finally {
        setLoadingProducts(false);
      }
    };

    void loadProducts();
    return () => controller.abort();
  }, [searchValue, storeRevision]);

  const runSearch = () => {
    const keyword = searchValue.trim();
    const query = new URLSearchParams();
    query.set("name", "Tất cả");
    query.set("backTo", "/dashboard");
    query.set("sort", "newest");

    if (keyword) {
      query.set("keyword", keyword);
    }

    router.push(`/category-products/all?${query.toString()}`);
  };

  const displayCategories = useMemo(
    () => [
      {
        categoryId: "all",
        name: "Tất cả",
        description: null,
        imageUrl:
          "https://ujgnuwlljslwokblmrwi.supabase.co/storage/v1/object/public/General/products%20(1).png",
      },
      ...categories,
    ],
    [categories],
  );
  const twoRowCategories = useMemo(
    () => displayCategories.slice(0, categoryColumns * 2),
    [displayCategories, categoryColumns],
  );
  const productRowSplit = Math.min(4, Math.ceil(products.length / 2));
  const freshProducts = useMemo(() => products.slice(0, productRowSplit), [products, productRowSplit]);
  const dealProducts = useMemo(() => products.slice(productRowSplit, 8), [products, productRowSplit]);
  const allProductsHref = `/category-products/all?${new URLSearchParams({
    name: "Tất cả",
    backTo: "/dashboard",
    sort: "newest",
  }).toString()}`;

  return (
    <div className={ui.page}>
      <div className={ui.shell}>
        <header className={ui.header}>
          <Link href="/dashboard" className={ui.brand} aria-label="GreenPlus - Trang chủ">
            <span className={ui.brandIcon}><Sprout size={26} aria-hidden="true" /></span>
            <div><strong>GreenPlus</strong><small>Đi chợ theo cách của bạn</small></div>
          </Link>
          <span className={ui.headerNote}>Nông sản &amp; thực phẩm</span>
        </header>
        <div className={ui.storePicker}>
          <StoreSelector />
        </div>

        <main className={ui.main}>
          <div className={ui.welcome}>
            <h1>Hôm nay bạn cần gì?</h1>
            <p>Khám phá sản phẩm tươi sạch và chọn món cho bữa ăn của bạn.</p>
          </div>

          <section className={ui.searchRow} aria-label="Tìm sản phẩm">
            <div className={ui.searchBox}>
              <Search size={21} aria-hidden="true" />
              <input
                value={searchValue}
                onChange={(event) => setSearchValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    runSearch();
                  }
                }}
                placeholder="Tìm rau, trái cây, thực phẩm…"
                aria-label="Tìm kiếm sản phẩm"
              />
            </div>
            <button
              type="button"
              className={ui.searchButton}
              aria-label="Tìm kiếm"
              onClick={runSearch}
            >
              <Search size={22} aria-hidden="true" />
            </button>
          </section>

          <section className={ui.reveal} aria-label="Ưu đãi tại cửa hàng">
            <div className={ui.bannerScroller}>
              {promotions.length ? promotions.slice(0, 5).map(promotion => (
                <Link href="/ai/promotions" key={promotion.id} className={ui.bannerCard}>
                  <div>
                    <span className={ui.bannerEyebrow}>ƯU ĐÃI TẠI CỬA HÀNG</span>
                    <h2>{promotion.product_name}</h2>
                    <span className={ui.bannerAction}>
                      {promotion.discount_type === "percentage"
                        ? `Giảm ${promotion.discount_value}%`
                        : `Giảm ${promotion.discount_value.toLocaleString("vi-VN")}đ`}
                      {" · Xem ưu đãi "}
                      <ArrowRight size={16} aria-hidden="true" />
                    </span>
                  </div>
                  {promotion.image_url && (
                    <div className={ui.bannerImage}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={promotion.image_url} alt={`Khuyến mãi ${promotion.product_name}`} />
                    </div>
                  )}
                </Link>
              )) : (
                <Link href="/ai/promotions" className={ui.bannerCard}>
                  <div>
                    <span className={ui.bannerEyebrow}>CÙNG GREENPLUS MỖI NGÀY</span>
                    <h2>Thêm xanh cho<br />bữa ăn của bạn.</h2>
                    <span className={ui.bannerAction}>Khám phá ưu đãi <ArrowRight size={16} aria-hidden="true" /></span>
                  </div>
                  <Sprout className={ui.bannerDecoration} strokeWidth={1} aria-hidden="true" />
                </Link>
              )}
            </div>
          </section>

          <section>
            <div className={ui.sectionHeader}>
              <h2>Danh mục</h2>
              <Link href="/category">
                Xem thêm <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>

            {loadingCategories && (
              <div className={ui.categoryGrid} aria-busy="true" aria-label="Đang tải danh mục">
                {Array.from({ length: categoryColumns }).map((_, idx) => (
                  <div key={idx} className={`${ui.skeletonCategory} ${ui.shimmer}`} />
                ))}
              </div>
            )}
            {!loadingCategories && categoryError && (
              <p className={`${ui.state} ${ui.error}`}>{categoryError}</p>
            )}
            {!loadingCategories && !categoryError && twoRowCategories.length === 0 && (
              <p className={ui.state}>Không có danh mục để hiển thị.</p>
            )}

            {!loadingCategories && !categoryError && twoRowCategories.length > 0 && (
              <div className={ui.categoryGrid}>
                {twoRowCategories.map((category, idx) => {
                  const hasImage =
                    Boolean(category.imageUrl) &&
                    !brokenImageIds[category.categoryId];
                  const categoryHref = `/category-products/${category.categoryId}?name=${encodeURIComponent(category.name)}&backTo=${encodeURIComponent("/dashboard")}`;

                  return (
                    <Link
                      key={category.categoryId}
                      href={categoryHref}
                      className={ui.categoryLink}
                    >
                      <article
                        className={ui.categoryCard}
                        style={{ "--i": idx } as React.CSSProperties}
                      >
                        <div className={ui.categoryMedia}>
                          {hasImage ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={category.imageUrl ?? ""}
                              alt={category.name}
                              className={ui.artImage}
                              onError={() =>
                                setBrokenImageIds((previous) => ({
                                  ...previous,
                                  [category.categoryId]: true,
                                }))
                              }
                            />
                          ) : (
                            <StorefrontArt name={category.name} />
                          )}
                        </div>
                        <div className={ui.categoryName}>{category.name}</div>
                      </article>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          <section>
            <div className={ui.sectionHeader}>
              <h2>Nông sản tươi ngon</h2>
              <Link href={allProductsHref}>
                Xem thêm <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
            {loadingProducts && (
              <div className={ui.productGrid} aria-busy="true" aria-label="Đang tải sản phẩm">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div key={idx} className={ui.skeletonCard}>
                    <div className={`${ui.skeletonMedia} ${ui.shimmer}`} />
                    <div className={`${ui.skeletonLine} ${ui.shimmer}`} />
                    <div className={`${ui.skeletonLine} ${ui.skeletonLineShort} ${ui.shimmer}`} />
                  </div>
                ))}
              </div>
            )}
            {!loadingProducts && productsError && (
              <p className={`${ui.state} ${ui.error}`}>{productsError}</p>
            )}
            {!loadingProducts && !productsError && (
              <div className={ui.productGrid}>
                {freshProducts.map((product, idx) => (
                  <StorefrontProductCard
                    key={product.productId}
                    product={product}
                    index={idx}
                    href={`/product-detail/${product.productId}?backTo=${encodeURIComponent("/dashboard")}`}
                    pending={cartActionLoading}
                    onAdd={() => handleAddToCart(product.productId)}
                  />
                ))}
              </div>
            )}
          </section>

          <section>
            <div className={ui.sectionHeader}>
              <h2>Khám phá thêm</h2>
              <Link href={allProductsHref}>
                Xem thêm <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
            {!loadingProducts && !productsError && dealProducts.length === 0 && (
              <p className={ui.state}>Chưa có thêm sản phẩm tại cửa hàng.</p>
            )}
            <div className={ui.productGrid}>
              {dealProducts.map((product, idx) => (
                <StorefrontProductCard
                  key={product.productId}
                  product={product}
                  index={idx}
                  href={`/product-detail/${product.productId}?backTo=${encodeURIComponent("/dashboard")}`}
                  pending={cartActionLoading}
                  onAdd={() => handleAddToCart(product.productId)}
                />
              ))}
            </div>
          </section>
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
};

export default Dashboard;
