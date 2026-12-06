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
import home from "./Dashboard.module.css";
import { ArrowRight, CheckCircle2, CircleAlert, Leaf, ScanLine, Search, ShoppingCart, Sprout, Truck, UserRound } from "lucide-react";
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
          "/icons/icon-192.png",
      },
      ...categories,
    ],
    [categories],
  );
  const featuredCategories = useMemo(
    () => displayCategories.slice(0, 6),
    [displayCategories],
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
    <div className={`${ui.page} ${home.page}`} data-gp-storefront-home>
      <div className={`${ui.shell} ${home.shell}`}>
        <header className={home.header}>
          <div className={home.topRow}>
            <Link href="/dashboard" className={`${ui.brand} ${home.brand}`} aria-label="GreenPlus - Trang chủ">
              <span className={ui.brandIcon}><Sprout size={26} aria-hidden="true" /></span>
              <div><strong>GreenPlus</strong><small>Đi chợ theo cách của bạn</small></div>
            </Link>
            <div className={home.storePicker}>
              <StoreSelector />
            </div>
            <section className={`${ui.searchRow} ${home.search}`} aria-label="Tìm sản phẩm">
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
            <Link href="/cart" className={home.cartLink} aria-label="Giỏ hàng">
              <ShoppingCart size={21} aria-hidden="true" /><span>Giỏ hàng</span>
            </Link>
            <Link href="/profile" className={home.profileLink} aria-label="Hồ sơ">
              <UserRound size={21} aria-hidden="true" />
            </Link>
          </div>
          <div className={home.secondaryRow}>
            <NavigationBar placement="header" className={home.navigation} />
            <Link href="/profile/scan-batch" className={home.qrLink}><ScanLine size={18} aria-hidden="true" />Truy xuất QR</Link>
          </div>
        </header>

        <main className={`${ui.main} ${home.main}`}>
          <section className={home.heroGrid} aria-label="Khám phá GreenPlus">
            <div className={home.hero}>
              <div className={home.heroCopy}>
                <p className={home.eyebrow}>TƯƠI XANH MỖI NGÀY</p>
                <h1>Ăn lành.<br />Sống xanh.</h1>
                <p className={home.heroDescription}>Chọn thực phẩm tươi ngon, khám phá nguồn gốc và chăm sóc bữa ăn của bạn.</p>
                <Link href={allProductsHref} className={home.heroAction}><ArrowRight size={16} aria-hidden="true" />Khám phá sản phẩm</Link>
              </div>
              {/* Decorative artwork reused from the supplied prototype; product photos remain API data. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/illustrations/market-basket.svg" alt="" aria-hidden="true" className={home.heroArt} />
            </div>
            <div className={home.promos}>
              <div className={home.offerScroller} aria-label="Ưu đãi tại cửa hàng">
                {promotions.length ? promotions.slice(0, 5).map(promotion => (
                  <Link href="/ai/promotions" key={promotion.id} className={home.promoCard}>
                    <div className={home.promoCopy}>
                      <p className={home.eyebrow}>ƯU ĐÃI CỬA HÀNG</p>
                      <h2>
                        {promotion.discount_type === "percentage"
                          ? `Giảm ${promotion.discount_value}%`
                          : `Giảm ${promotion.discount_value.toLocaleString("vi-VN")}đ`}
                      </h2>
                      <p className={home.promoProduct}>{promotion.product_name}</p>
                    </div>
                    <span className={home.promoAction}>Xem ưu đãi <ArrowRight size={14} aria-hidden="true" /></span>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={promotion.image_url || "/illustrations/market-orange.svg"} alt="" className={home.promoArt} />
                  </Link>
                )) : (
                  <Link href="/ai/promotions" className={home.promoCard}>
                    <div className={home.promoCopy}>
                      <p className={home.eyebrow}>KHÁM PHÁ ƯU ĐÃI</p>
                      <h2>Ưu đãi của cửa hàng</h2>
                    </div>
                    <span className={home.promoAction}>Xem chương trình <ArrowRight size={14} aria-hidden="true" /></span>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/illustrations/market-orange.svg" alt="" aria-hidden="true" className={home.promoArt} />
                  </Link>
                )}
              </div>
              <Link href="/ai/recipes" className={`${home.promoCard} ${home.aiCard}`}>
                <div className={home.promoCopy}>
                  <p className={home.eyebrow}>GREENPLUS AI</p>
                  <h2>Bữa ngon từ nguyên liệu sẵn có.</h2>
                </div>
                <span className={home.promoAction}>Gợi ý thực đơn <ArrowRight size={14} aria-hidden="true" /></span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/illustrations/market-greens.svg" alt="" aria-hidden="true" className={home.promoArt} />
              </Link>
            </div>
          </section>

          <div className={home.benefits} aria-label="Tiện ích mua sắm">
            <Link href="/profile/scan-batch" className={home.benefit}><ScanLine size={23} aria-hidden="true" /><span><strong>Truy xuất nguồn gốc</strong><small>Tra cứu thông tin từng lô hàng</small></span></Link>
            <Link href="/orders" className={home.benefit}><Truck size={23} aria-hidden="true" /><span><strong>Theo dõi đơn hàng</strong><small>Cập nhật trạng thái giao hàng</small></span></Link>
            <Link href="/category" className={home.benefit}><Leaf size={23} aria-hidden="true" /><span><strong>Mua sắm xanh</strong><small>Chọn thực phẩm theo nhu cầu</small></span></Link>
          </div>

          <section>
            <div className={ui.sectionHeader}>
              <div className={home.sectionHeading}><h2>Mua theo danh mục</h2><p>Tìm thực phẩm phù hợp với bạn</p></div>
              <Link href="/category">
                Xem thêm <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>

            {loadingCategories && (
              <div className={`${ui.categoryGrid} ${home.categories}`} aria-busy="true" aria-label="Đang tải danh mục">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className={`${ui.skeletonCategory} ${ui.shimmer}`} />
                ))}
              </div>
            )}
            {!loadingCategories && categoryError && (
              <p className={`${ui.state} ${ui.error}`}>{categoryError}</p>
            )}
            {!loadingCategories && !categoryError && featuredCategories.length === 0 && (
              <p className={ui.state}>Không có danh mục để hiển thị.</p>
            )}

            {!loadingCategories && !categoryError && featuredCategories.length > 0 && (
              <div className={`${ui.categoryGrid} ${home.categories}`}>
                {featuredCategories.map((category, idx) => {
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
              <div className={home.sectionHeading}><h2>Gợi ý hôm nay</h2><p>Sản phẩm tại cửa hàng bạn đã chọn</p></div>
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
            {!loadingProducts && !productsError && products.length === 0 && (
              <p className={ui.state}>Chưa có sản phẩm phù hợp. Hãy thử từ khóa khác hoặc chọn cửa hàng khác.</p>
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
