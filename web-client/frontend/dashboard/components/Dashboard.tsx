"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flame,
  LayoutGrid,
  ScanLine,
  Search,
  ShoppingCart,
  Sparkles,
  Tag,
  Truck,
  Zap,
} from "lucide-react";
import { useAuthStore } from "@/lib/stores/authStore";
import { useCartUiStore } from "@/lib/stores/cartUiStore";
import { useQuickCheckoutStore } from "@/lib/stores/quickCheckoutStore";
import { storeFetch } from "@/lib/stores/store-fetch";
import {
  STORE_CHANGE_EVENT,
  selectedStoreId,
} from "@/lib/stores/store-selection";
import CustomerHeader from "../../shared/components/CustomerHeader";
import StorefrontProductCard, {
  computeDiscountedPrice,
  formatVnd,
  pickBestCheckoutPromotion,
  StorefrontArt,
} from "../../shared/components/StorefrontProductCard";
import ui from "../../shared/storefront.module.css";
import home from "./Dashboard.module.css";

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
  unit?: string | null;
  description?: string | null;
  imageUrl: string | null;
  categoryId: string | null;
  categoryName: string | null;
  certification?: string | null;
  price: number | null;
  isAvailable: boolean;
  availableQuantity: number;
  nearestExpireDate?: string | null;
  canPurchase: boolean;
  ratingAverage?: number | null;
  reviewCount?: number;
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

type ShelfSort = "newest" | "price_asc" | "rating";

type CountdownParts = {
  days: number;
  hours: string;
  minutes: string;
  seconds: string;
};

function computeCountdown(
  targetIso: string | null,
  nowMs: number,
): CountdownParts | null {
  if (!targetIso) return null;
  const endMs = Date.parse(targetIso);
  if (!Number.isFinite(endMs) || endMs <= nowMs) return null;
  const totalSec = Math.floor((endMs - nowMs) / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return {
    days,
    hours: String(hours).padStart(2, "0"),
    minutes: String(minutes).padStart(2, "0"),
    seconds: String(seconds).padStart(2, "0"),
  };
}

const HERO_SLIDE_COUNT = 3;

const Dashboard = () => {
  const router = useRouter();
  const { isAuthenticated, user: authUser } = useAuthStore();
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [brokenImageIds, setBrokenImageIds] = useState<Record<string, boolean>>(
    {},
  );
  const [promotions, setPromotions] = useState<ActivePromotion[]>([]);
  const [activePromoIndex, setActivePromoIndex] = useState(0);
  const [promoPaused, setPromoPaused] = useState(false);
  const promoScrollerRef = useRef<HTMLDivElement | null>(null);

  const [heroSlide, setHeroSlide] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [searchValue, setSearchValue] = useState("");
  const [cartActionLoading, setCartActionLoading] = useState(false);
  const [selectedShelfTab, setSelectedShelfTab] = useState<string>("all");
  const [shelfSort, setShelfSort] = useState<ShelfSort>("newest");
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const applyCartSnapshot = useCartUiStore((state) => state.applyCartSnapshot);
  const showToast = useCartUiStore((state) => state.showToast);
  const openQuickCheckout = useQuickCheckoutStore(
    (state) => state.openQuickCheckout,
  );

  const [storeRevision, setStoreRevision] = useState(0);
  useEffect(() => {
    const changed = () => setStoreRevision((n) => n + 1);
    window.addEventListener(STORE_CHANGE_EVENT, changed);
    return () => window.removeEventListener(STORE_CHANGE_EVENT, changed);
  }, []);

  useEffect(() => {
    const store = selectedStoreId();
    const controller = new AbortController();
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      if (!store) {
        setPromotions([]);
        return;
      }
      try {
        const response = await fetch(
          `/api/promotions?storeId=${encodeURIComponent(store)}`,
          { cache: "no-store", signal: controller.signal },
        );
        if (!response.ok) throw new Error("Khuyến mãi chưa sẵn sàng");
        const result = (await response.json()) as {
          items?: ActivePromotion[];
        };
        if (!controller.signal.aborted) {
          setPromotions(result.items ?? []);
        }
      } catch {
        if (!controller.signal.aborted) setPromotions([]);
      }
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

  const nearestPromoEndAt = useMemo(() => {
    const validEnds = promotions
      .map((p) => p.end_at)
      .filter((end) => Number.isFinite(Date.parse(end)))
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    return validEnds[0] ?? null;
  }, [promotions]);

  useEffect(() => {
    if (!nearestPromoEndAt) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [nearestPromoEndAt]);

  // Auto-advance Hero Commercial Carousel every 5.5s (pauses on hover/focus)
  useEffect(() => {
    if (heroPaused) return;
    const timer = window.setInterval(() => {
      setHeroSlide((prev) => (prev + 1) % HERO_SLIDE_COUNT);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [heroPaused]);

  const spotlightPromotions = useMemo(() => {
    return [...promotions]
      .sort((a, b) => Number(b.discount_value) - Number(a.discount_value))
      .slice(0, 4);
  }, [promotions]);

  // Auto-advance Right Spotlight Deal Carousel every 4.5s (pauses on hover/touch)
  useEffect(() => {
    if (promoPaused || spotlightPromotions.length <= 1) return;
    const timer = window.setInterval(() => {
      setActivePromoIndex((prev) => {
        const next = (prev + 1) % spotlightPromotions.length;
        const el = promoScrollerRef.current;
        if (el && el.clientWidth > 0) {
          el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
        }
        return next;
      });
    }, 4500);
    return () => window.clearInterval(timer);
  }, [promoPaused, spotlightPromotions.length]);

  const countdown = useMemo(
    () => computeCountdown(nearestPromoEndAt, nowMs),
    [nearestPromoEndAt, nowMs],
  );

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

  useEffect(() => {
    const controller = new AbortController();

    const loadCategories = async () => {
      setLoadingCategories(true);
      setCategoryError(null);

      try {
        const response = await storeFetch("/api/categories?sort=name_asc", {
          signal: controller.signal,
        });
        const data = (await response.json()) as
          | CategoriesResponse
          | { error?: string };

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
        query.set("limit", "16");

        if (searchValue.trim()) {
          query.set("keyword", searchValue.trim());
        }

        const response = await storeFetch(
          `/api/products?${query.toString()}`,
          {
            signal: controller.signal,
          },
        );
        const data = (await response.json()) as
          | ProductsResponse
          | { error?: string };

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
        imageUrl: null,
      },
      ...categories,
    ],
    [categories],
  );

  const productById = useMemo(() => {
    const map = new Map<string, ProductItem>();
    for (const p of products) map.set(p.productId, p);
    return map;
  }, [products]);

  const flashDealProducts = useMemo(() => {
    return products
      .filter((p) => p.canPurchase && promotionByProductId.has(p.productId))
      .sort((a, b) => {
        const aVal = promotionByProductId.get(a.productId)?.discount_value ?? 0;
        const bVal = promotionByProductId.get(b.productId)?.discount_value ?? 0;
        return bVal - aVal;
      })
      .slice(0, 4);
  }, [products, promotionByProductId]);

  const topDiscountPercent = useMemo(() => {
    let best = 0;
    for (const promo of promotions) {
      if (promo.discount_type === "percentage") {
        best = Math.max(best, Math.round(Number(promo.discount_value) || 0));
      }
    }
    return best;
  }, [promotions]);

  const tickerItems = useMemo(() => {
    const items: string[] = [];
    spotlightPromotions.slice(0, 3).forEach((promo) => {
      const tag =
        promo.discount_type === "percentage"
          ? `giảm ${Math.round(promo.discount_value)}%`
          : `giảm ${promo.discount_value.toLocaleString("vi-VN")}đ`;
      items.push(`🔥 ${promo.product_name} ${tag} hôm nay`);
    });
    items.push("✓ Nông sản truy xuất nguồn gốc QR từng lô");
    items.push("🚚 Giao nhanh nội vùng · Kiểm tra hàng trước khi thanh toán");
    items.push("📅 Đặt lịch giao định kỳ hàng tuần — tạm dừng 1 chạm");
    items.push("✨ Trợ lý GreenPlus AI gợi ý thực đơn từ nguyên liệu sẵn có");
    return items;
  }, [spotlightPromotions]);

  const shelfCategories = useMemo(() => {
    const present = new Map<string, string>();
    for (const p of products) {
      if (p.categoryId && p.categoryName) {
        present.set(p.categoryId, p.categoryName);
      }
    }
    return Array.from(present.entries()).map(([id, name]) => ({ id, name }));
  }, [products]);

  const activeShelfTab = useMemo(() => {
    if (selectedShelfTab === "all") return "all";
    if (selectedShelfTab === "deals" && flashDealProducts.length > 0) {
      return "deals";
    }
    if (shelfCategories.some((c) => c.id === selectedShelfTab)) {
      return selectedShelfTab;
    }
    return "all";
  }, [selectedShelfTab, flashDealProducts.length, shelfCategories]);

  const shelfProducts = useMemo(() => {
    let filtered = products;
    if (activeShelfTab === "deals") {
      filtered = products.filter((p) => promotionByProductId.has(p.productId));
    } else if (activeShelfTab !== "all") {
      filtered = products.filter((p) => p.categoryId === activeShelfTab);
    }

    const sorted = [...filtered];
    if (shelfSort === "price_asc") {
      sorted.sort((a, b) => {
        const aPrice =
          computeDiscountedPrice(
            a.price,
            promotionByProductId.get(a.productId),
          ) ??
          a.price ??
          Number.MAX_SAFE_INTEGER;
        const bPrice =
          computeDiscountedPrice(
            b.price,
            promotionByProductId.get(b.productId),
          ) ??
          b.price ??
          Number.MAX_SAFE_INTEGER;
        return aPrice - bPrice;
      });
    } else if (shelfSort === "rating") {
      sorted.sort((a, b) => (b.ratingAverage ?? 0) - (a.ratingAverage ?? 0));
    }
    return sorted;
  }, [products, activeShelfTab, shelfSort, promotionByProductId]);

  const allProductsHref = `/category-products/all?${new URLSearchParams({
    name: "Tất cả",
    backTo: "/dashboard",
    sort: "newest",
  }).toString()}`;

  const topPromo = spotlightPromotions[0] ?? null;
  const topPromoProduct = topPromo
    ? productById.get(topPromo.product_id) ?? null
    : null;
  const topPromoDiscounted = topPromo
    ? computeDiscountedPrice(topPromoProduct?.price ?? null, topPromo)
    : null;

  return (
    <div className={`${ui.page} ${home.page}`} data-gp-storefront-home>
      <div className={`${ui.shell} ${home.shell}`}>
        <CustomerHeader
          search={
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
                  placeholder="Tìm rau củ, trái cây, thịt cá tươi sống…"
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
          }
        />

        <main className={`${ui.main} ${home.main}`}>
          {/* 0. Smooth Commercial Announcement Ticker (pauses on hover) */}
          <div
            className={home.tickerBar}
            aria-label="Thông báo ưu đãi và tiện ích cửa hàng"
          >
            <div className={home.tickerTrack}>
              {[0, 1].map((dup) => (
                <div
                  key={dup}
                  className={home.tickerGroup}
                  aria-hidden={dup === 1 ? "true" : undefined}
                >
                  {tickerItems.map((text, idx) => (
                    <span key={`${dup}-${idx}`} className={home.tickerItem}>
                      <span>{text}</span>
                      <span className={home.tickerDot} aria-hidden="true">
                        •
                      </span>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>

          {/* 1. Full-Bleed Photography Commercial Hero Carousel + Balanced 50/50 Side Banners */}
          <section className={home.heroGrid} aria-label="Siêu thị GreenPlus">
            <div
              className={`${home.hero} ${
                heroSlide === 1
                  ? home.heroThemeDeal
                  : heroSlide === 2
                    ? home.heroThemeSmart
                    : home.heroThemeFresh
              }`}
              onMouseEnter={() => setHeroPaused(true)}
              onMouseLeave={() => setHeroPaused(false)}
              onFocus={() => setHeroPaused(true)}
              onBlur={() => setHeroPaused(false)}
            >
              {/* Full-bleed Studio Photography Background with Subtle Ken Burns Motion */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={heroSlide}
                src={
                  heroSlide === 1
                    ? "/banners/hero-flash-deals.jpg"
                    : heroSlide === 2
                      ? "/banners/hero-weekly-box.jpg"
                      : "/banners/hero-fresh-harvest.jpg"
                }
                alt=""
                aria-hidden="true"
                className={home.heroBgImg}
              />
              <div className={home.heroScrim} aria-hidden="true" />

              <div key={`slide-${heroSlide}`} className={home.heroInner}>
                {heroSlide === 0 ? (
                  <>
                    <div className={home.heroCopy}>
                      <span className={home.heroPill}>
                        <Flame size={13} aria-hidden="true" />
                        <span>THU HOẠCH MỖI SÁNG · GIAO NHANH NỘI VÙNG</span>
                      </span>
                      <h1>Đi chợ nông sản sạch, giao tận bếp hôm nay.</h1>
                      <p className={home.heroDescription}>
                        Rau củ tuyển chọn theo lô, hiển thị rõ hạn sử dụng và
                        chứng nhận nguồn gốc trực tiếp từ cửa hàng gần bạn.
                      </p>
                      <div className={home.heroTrustRow}>
                        <span>
                          <CheckCircle2 size={13} aria-hidden="true" /> Truy
                          xuất QR từng lô
                        </span>
                        <span>
                          <CheckCircle2 size={13} aria-hidden="true" /> Kiểm
                          hàng khi nhận
                        </span>
                      </div>
                      <div className={home.heroActions}>
                        <Link
                          href={
                            flashDealProducts.length > 0
                              ? "#flash-deals"
                              : "/ai/promotions"
                          }
                          className={`${home.heroPrimaryCta} ${home.sheenBtn}`}
                        >
                          <Tag size={15} aria-hidden="true" />
                          <span>
                            {flashDealProducts.length > 0
                              ? `Săn ${flashDealProducts.length} deal giá sốc`
                              : "Xem ưu đãi cửa hàng"}
                          </span>
                        </Link>
                        <Link
                          href={allProductsHref}
                          className={home.heroGhostCta}
                        >
                          <span>Xem kệ hàng</span>
                          <ArrowRight size={15} aria-hidden="true" />
                        </Link>
                      </div>
                    </div>

                    <div className={home.heroEditorialRight}>
                      <span className={home.heroLiveChip}>
                        <span className={home.liveDot} aria-hidden="true" />
                        <span>Tươi sạch VietGAP · Giao nhanh 2h</span>
                      </span>
                    </div>
                  </>
                ) : heroSlide === 1 ? (
                  <>
                    <div className={home.heroCopy}>
                      <span className={home.heroPillHot}>
                        <Flame size={13} aria-hidden="true" />
                        <span>KHUYẾN MÃI HOT TẠI CỬA HÀNG</span>
                      </span>
                      <h1>
                        {topDiscountPercent > 0
                          ? `Giá sốc hôm nay — Giảm tới ${topDiscountPercent}%!`
                          : "Săn ưu đãi nông sản tươi giá tốt mỗi ngày!"}
                      </h1>
                      <p className={home.heroDescription}>
                        {topPromo
                          ? `Nổi bật: ${topPromo.product_name} đang ưu đãi trực tiếp theo lô trong ngày. Số lượng có hạn.`
                          : "Khám phá các chương trình khuyến mãi đang áp dụng trực tiếp ngay tại cửa hàng bạn chọn."}
                      </p>
                      <div className={home.heroActions}>
                        <Link
                          href={
                            topPromo
                              ? `/product-detail/${topPromo.product_id}?backTo=${encodeURIComponent("/dashboard")}`
                              : "/ai/promotions"
                          }
                          className={`${home.heroPrimaryCta} ${home.sheenBtn}`}
                        >
                          <Flame size={15} aria-hidden="true" />
                          <span>
                            {topPromo ? "Mua ngay giá ưu đãi" : "Xem ưu đãi"}
                          </span>
                        </Link>
                        <Link
                          href="/ai/promotions"
                          className={home.heroGhostCta}
                        >
                          <span>Tất cả khuyến mãi</span>
                          <ArrowRight size={15} aria-hidden="true" />
                        </Link>
                      </div>
                    </div>

                    <div className={home.heroEditorialRight}>
                      {topPromo ? (
                        <Link
                          href={`/product-detail/${topPromo.product_id}?backTo=${encodeURIComponent("/dashboard")}`}
                          className={home.heroFloatingDealTag}
                        >
                          <span className={home.heroFloatingDealBadge}>
                            {topPromo.discount_type === "percentage"
                              ? `-${Math.round(topPromo.discount_value)}%`
                              : `-${topPromo.discount_value.toLocaleString("vi-VN")}đ`}
                          </span>
                          <div className={home.heroFloatingDealMeta}>
                            <strong>{topPromo.product_name}</strong>
                            {topPromoDiscounted !== null &&
                            topPromoProduct?.price ? (
                              <span className={home.heroFloatingDealPrice}>
                                <b>{formatVnd(topPromoDiscounted)}</b>
                                <s>{formatVnd(topPromoProduct.price)}</s>
                              </span>
                            ) : (
                              <span className={home.heroFloatingDealSub}>
                                Xem ưu đãi ngay
                              </span>
                            )}
                          </div>
                        </Link>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <>
                    <div className={home.heroCopy}>
                      <span className={home.heroPill}>
                        <CalendarClock size={13} aria-hidden="true" />
                        <span>TIỆN ÍCH THÔNG MINH GREENPLUS</span>
                      </span>
                      <h1>Đặt giao định kỳ & Truy xuất QR minh bạch.</h1>
                      <p className={home.heroDescription}>
                        Lên lịch nhận nông sản mỗi tuần — hệ thống nhắc lịch
                        sớm trước khi đến hạn, tạm dừng hay đổi lịch chỉ 1 chạm.
                      </p>
                      <div className={home.heroActions}>
                        <Link
                          href="/subscriptions"
                          className={`${home.heroPrimaryCta} ${home.sheenBtn}`}
                        >
                          <CalendarClock size={15} aria-hidden="true" />
                          <span>Quản lý đơn định kỳ</span>
                        </Link>
                        <Link
                          href="/profile/scan-batch"
                          className={home.heroGhostCta}
                        >
                          <ScanLine size={15} aria-hidden="true" />
                          <span>Truy xuất QR</span>
                        </Link>
                      </div>
                    </div>

                    <div className={home.heroEditorialRight}>
                      <span className={home.heroLiveChip}>
                        <ScanLine size={14} aria-hidden="true" />
                        <span>100% nông sản minh bạch lô & hạn dùng</span>
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Hero Carousel Controls */}
              <div className={home.heroControls}>
                <div
                  className={home.heroDots}
                  role="tablist"
                  aria-label="Chọn banner nổi bật"
                >
                  {[0, 1, 2].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      role="tab"
                      aria-selected={heroSlide === idx}
                      aria-label={`Banner ${idx + 1}`}
                      className={`${home.heroDot}${heroSlide === idx ? ` ${home.heroDotActive}` : ""}`}
                      onClick={() => setHeroSlide(idx)}
                    />
                  ))}
                </div>
                <div className={home.heroArrows}>
                  <button
                    type="button"
                    className={home.heroArrowBtn}
                    aria-label="Banner trước"
                    onClick={() =>
                      setHeroSlide(
                        (prev) =>
                          (prev - 1 + HERO_SLIDE_COUNT) % HERO_SLIDE_COUNT,
                      )
                    }
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={home.heroArrowBtn}
                    aria-label="Banner tiếp theo"
                    onClick={() =>
                      setHeroSlide((prev) => (prev + 1) % HERO_SLIDE_COUNT)
                    }
                  >
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            <div className={home.promos}>
              {/* Top 50%: Full-Bleed Real-Product Spotlight Deal Card */}
              <div
                className={home.offerWrap}
                onMouseEnter={() => setPromoPaused(true)}
                onMouseLeave={() => setPromoPaused(false)}
                onTouchStart={() => setPromoPaused(true)}
                onTouchEnd={() => setPromoPaused(false)}
              >
                <div
                  ref={promoScrollerRef}
                  className={home.offerScroller}
                  aria-label="Deal nổi bật tại cửa hàng"
                  onScroll={(event) => {
                    const el = event.currentTarget;
                    if (!el.clientWidth) return;
                    const idx = Math.round(el.scrollLeft / el.clientWidth);
                    setActivePromoIndex(idx);
                  }}
                >
                  {spotlightPromotions.length > 0 ? (
                    spotlightPromotions.map((promotion) => {
                      const matchedProd = productById.get(promotion.product_id);
                      const basePrice = matchedProd?.price ?? null;
                      const discounted = computeDiscountedPrice(
                        basePrice,
                        promotion,
                      );
                      const dealHref = `/product-detail/${promotion.product_id}?backTo=${encodeURIComponent("/dashboard")}`;
                      return (
                        <Link
                          href={dealHref}
                          key={promotion.id}
                          className={home.dealCard}
                        >
                          <div className={home.dealBgMedia} aria-hidden="true">
                            {promotion.image_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={promotion.image_url}
                                alt=""
                                className={home.dealBgImg}
                              />
                            ) : (
                              <StorefrontArt name={promotion.product_name} />
                            )}
                          </div>
                          <div className={home.dealScrim} aria-hidden="true" />
                          <div className={home.dealCopy}>
                            <span className={home.dealBadge}>
                              <Flame size={11} aria-hidden="true" />
                              {promotion.discount_type === "percentage"
                                ? `GIẢM ${Math.round(promotion.discount_value)}%`
                                : `GIẢM ${promotion.discount_value.toLocaleString("vi-VN")}đ`}
                            </span>
                            <h2 className={home.dealTitle}>
                              {promotion.product_name}
                            </h2>
                            {discounted !== null && basePrice !== null ? (
                              <p className={home.dealPriceRow}>
                                <strong>{formatVnd(discounted)}</strong>
                                <span>{formatVnd(basePrice)}</span>
                              </p>
                            ) : (
                              <p className={home.dealSub}>
                                Ưu đãi trực tiếp tại cửa hàng
                              </p>
                            )}
                            <span className={home.dealAction}>
                              Săn ngay{" "}
                              <ArrowRight size={13} aria-hidden="true" />
                            </span>
                          </div>
                        </Link>
                      );
                    })
                  ) : (
                    <Link href="/ai/promotions" className={home.dealCard}>
                      <div className={home.dealBgMedia} aria-hidden="true">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src="/banners/hero-flash-deals.jpg"
                          alt=""
                          className={home.dealBgImg}
                        />
                      </div>
                      <div className={home.dealScrim} aria-hidden="true" />
                      <div className={home.dealCopy}>
                        <span className={home.dealBadge}>
                          <Flame size={11} aria-hidden="true" />
                          ƯU ĐÃI CỬA HÀNG
                        </span>
                        <h2 className={home.dealTitle}>
                          Săn giá tốt mỗi ngày tại GreenPlus
                        </h2>
                        <span className={home.dealAction}>
                          Xem chương trình{" "}
                          <ArrowRight size={13} aria-hidden="true" />
                        </span>
                      </div>
                    </Link>
                  )}
                </div>

                {spotlightPromotions.length > 1 ? (
                  <div
                    className={home.offerDots}
                    role="tablist"
                    aria-label="Chọn deal nổi bật"
                  >
                    {spotlightPromotions.map((promotion, idx) => (
                      <button
                        key={promotion.id}
                        type="button"
                        role="tab"
                        aria-selected={activePromoIndex === idx}
                        aria-label={`Ưu đãi ${idx + 1}: ${promotion.product_name}`}
                        className={`${home.offerDot}${activePromoIndex === idx ? ` ${home.offerDotActive}` : ""}`}
                        onClick={() => {
                          const el = promoScrollerRef.current;
                          if (!el) return;
                          el.scrollTo({
                            left: idx * el.clientWidth,
                            behavior: "smooth",
                          });
                          setActivePromoIndex(idx);
                        }}
                      />
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Bottom 50%: Full-Bleed Studio Photography AI Menu Banner */}
              <Link href="/ai/recipes" className={home.aiShortcutCard}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/banners/side-ai-menu.jpg"
                  alt=""
                  aria-hidden="true"
                  className={home.aiBgImg}
                />
                <div className={home.aiScrim} aria-hidden="true" />
                <div className={home.aiCopy}>
                  <span className={home.aiEyebrow}>
                    <Sparkles size={11} aria-hidden="true" />
                    <span>TRỢ LÝ THỰC ĐƠN AI</span>
                  </span>
                  <h2 className={home.aiTitle}>
                    Hôm nay nấu gì ngon từ nông sản sẵn có?
                  </h2>
                  <span className={home.aiCta}>
                    Gợi ý thực đơn <ArrowRight size={13} aria-hidden="true" />
                  </span>
                </div>
              </Link>
            </div>
          </section>

          {/* 2. Elevated Quick Category Showcase */}
          <section
            className={home.categorySection}
            aria-label="Danh mục nổi bật"
          >
            <div className={home.compactSectionHead}>
              <h2>Danh mục sản phẩm</h2>
              <Link href="/category" className={home.sectionMoreLink}>
                <span>Tất cả danh mục</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>

            {loadingCategories ? (
              <div className={home.categoryStrip} aria-busy="true">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className={`${home.categoryTileSkeleton} ${ui.shimmer}`}
                  />
                ))}
              </div>
            ) : categoryError ? (
              <p className={`${ui.state} ${ui.error}`}>{categoryError}</p>
            ) : (
              <div className={home.categoryStrip}>
                {displayCategories.slice(0, 8).map((category) => {
                  const hasImage =
                    Boolean(category.imageUrl) &&
                    !brokenImageIds[category.categoryId];
                  const categoryHref = `/category-products/${category.categoryId}?name=${encodeURIComponent(category.name)}&backTo=${encodeURIComponent("/dashboard")}`;
                  return (
                    <Link
                      key={category.categoryId}
                      href={categoryHref}
                      className={`${home.categoryTile}${
                        category.categoryId === "all"
                          ? ` ${home.categoryTileAll}`
                          : ""
                      }`}
                    >
                      <span
                        className={`${home.categoryThumb}${
                          category.categoryId === "all"
                            ? ` ${home.categoryThumbAll}`
                            : ""
                        }`}
                      >
                        {category.categoryId === "all" ? (
                          <LayoutGrid size={24} aria-hidden="true" />
                        ) : hasImage ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={category.imageUrl ?? ""}
                            alt={category.name}
                            onError={() =>
                              setBrokenImageIds((prev) => ({
                                ...prev,
                                [category.categoryId]: true,
                              }))
                            }
                          />
                        ) : (
                          <StorefrontArt name={category.name} />
                        )}
                      </span>
                      <span className={home.categoryLabel}>
                        {category.name}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* 3. High-Impact Fiery Flash Sale / Giá sốc hôm nay */}
          {!loadingProducts && flashDealProducts.length > 0 ? (
            <section
              id="flash-deals"
              className={home.flashShelf}
              aria-label="Ưu đãi giá sốc hôm nay"
            >
              <div className={home.flashHeader}>
                <div className={home.flashTitleGroup}>
                  <span className={home.flashIcon} aria-hidden="true">
                    <Flame size={21} />
                  </span>
                  <div>
                    <div className={home.flashHeadingRow}>
                      <h2 className={home.flashTitle}>
                        <Zap
                          size={19}
                          className={home.flashBolt}
                          aria-hidden="true"
                        />
                        <span>FLASH SALE · GIÁ SỐC HÔM NAY</span>
                      </h2>
                      <span className={home.flashLiveTag}>
                        <span
                          className={home.flashLiveDot}
                          aria-hidden="true"
                        />
                        ĐANG DIỄN RA
                      </span>
                    </div>
                    <p className={home.flashSub}>
                      Giảm giá trực tiếp từ cửa hàng · Số lượng ưu đãi có hạn
                      theo lô trong ngày
                    </p>
                  </div>
                </div>

                <div className={home.flashRight}>
                  {countdown ? (
                    <div
                      className={home.countdownWrap}
                      aria-label="Thời gian ưu đãi còn lại"
                    >
                      <span className={home.countdownCaption}>Kết thúc sau</span>
                      <div className={home.countdownBoxes}>
                        {countdown.days > 0 ? (
                          <span className={home.countdownDays}>
                            {countdown.days} ngày
                          </span>
                        ) : null}
                        <span className={home.countdownBox}>
                          {countdown.hours}
                        </span>
                        <span className={home.countdownColon}>:</span>
                        <span className={home.countdownBox}>
                          {countdown.minutes}
                        </span>
                        <span className={home.countdownColon}>:</span>
                        <span className={home.countdownBox}>
                          {countdown.seconds}
                        </span>
                      </div>
                    </div>
                  ) : null}
                  <Link href="/ai/promotions" className={home.flashMoreLink}>
                    <span>Tất cả ưu đãi</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              </div>

              <div className={home.flashBody}>
                {flashDealProducts.length <= 2 ? (
                  <div
                    className={`${home.flashSpotlightGrid}${
                      flashDealProducts.length === 1
                        ? ` ${home.flashSpotlightSingle}`
                        : ""
                    }`}
                  >
                    {flashDealProducts.map((product) => {
                      const promo = promotionByProductId.get(product.productId);
                      const basePrice = product.price;
                      const discounted = computeDiscountedPrice(
                        basePrice,
                        promo,
                      );
                      const savedAmount =
                        basePrice !== null &&
                        discounted !== null &&
                        basePrice > discounted
                          ? Math.round(basePrice - discounted)
                          : 0;
                      const discountLabel =
                        promo?.discount_type === "percentage"
                          ? `-${Math.round(promo.discount_value)}%`
                          : promo
                            ? `-${promo.discount_value.toLocaleString("vi-VN")}đ`
                            : "GIÁ SỐC";
                      const expiryMs = product.nearestExpireDate
                        ? Date.parse(product.nearestExpireDate)
                        : NaN;
                      const daysLeft = Number.isFinite(expiryMs)
                        ? Math.max(
                            0,
                            Math.ceil((expiryMs - nowMs) / 86_400_000),
                          )
                        : null;
                      // Visual urgency fill derived strictly from real stock (lower stock = hotter bar)
                      const stockHeatPct = Math.max(
                        28,
                        Math.min(
                          92,
                          Math.round(100 - Math.min(product.availableQuantity, 70)),
                        ),
                      );
                      const detailHref = `/product-detail/${product.productId}?backTo=${encodeURIComponent("/dashboard")}`;

                      return (
                        <article
                          key={product.productId}
                          className={home.flashHeroCard}
                        >
                          <Link
                            href={detailHref}
                            className={home.flashHeroMedia}
                          >
                            {product.imageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={product.imageUrl} alt={product.name} />
                            ) : (
                              <StorefrontArt name={product.name} />
                            )}
                            <span className={home.flashDiscountBurst}>
                              <Flame size={13} aria-hidden="true" />
                              {discountLabel}
                            </span>
                            {product.categoryName ? (
                              <span className={home.flashCatChip}>
                                {product.categoryName}
                              </span>
                            ) : null}
                          </Link>

                          <div className={home.flashHeroContent}>
                            <div className={home.flashHeroMetaRow}>
                              <span className={home.flashDealTag}>
                                <Zap size={12} aria-hidden="true" />
                                DEAL SỐC GIỚI HẠN
                              </span>
                              {daysLeft !== null ? (
                                <span className={home.flashExpiryPill}>
                                  HSD còn {daysLeft} ngày
                                </span>
                              ) : null}
                              {product.certification ? (
                                <span className={home.flashCertPill}>
                                  {product.certification}
                                </span>
                              ) : null}
                            </div>

                            <Link
                              href={detailHref}
                              className={home.flashHeroTitleLink}
                            >
                              <h3>{product.name}</h3>
                              {product.unit ? (
                                <span className={home.flashHeroUnit}>
                                  / {product.unit}
                                </span>
                              ) : null}
                            </Link>

                            {product.description ? (
                              <p className={home.flashHeroDesc}>
                                {product.description}
                              </p>
                            ) : null}

                            <div className={home.flashHeroPriceBlock}>
                              <strong className={home.flashHeroSalePrice}>
                                {formatVnd(discounted ?? basePrice)}
                              </strong>
                              {discounted !== null && basePrice !== null ? (
                                <span className={home.flashHeroOrigPrice}>
                                  {formatVnd(basePrice)}
                                </span>
                              ) : null}
                              {savedAmount > 0 ? (
                                <span className={home.flashSavePill}>
                                  Tiết kiệm {formatVnd(savedAmount)}
                                </span>
                              ) : null}
                            </div>

                            {/* Iconic Fiery E-Commerce Heat Bar (real availableQuantity) */}
                            <div className={home.flashHeatBarWrap}>
                              <div className={home.flashHeatTrack}>
                                <div
                                  className={home.flashHeatFill}
                                  style={{ width: `${stockHeatPct}%` }}
                                />
                                <span className={home.flashHeatLabel}>
                                  <Flame size={12} aria-hidden="true" />
                                  <span>
                                    Đang bán · Còn {product.availableQuantity}
                                    {product.unit ? ` ${product.unit}` : ""}
                                  </span>
                                </span>
                              </div>
                            </div>

                            <div className={home.flashHeroActions}>
                              <button
                                type="button"
                                className={`${home.flashBuyNowBtn} ${home.sheenBtn}`}
                                disabled={
                                  cartActionLoading || !product.canPurchase
                                }
                                onClick={() => handleBuyNow(product)}
                              >
                                <Zap size={16} aria-hidden="true" />
                                <span>Mua ngay giá sốc</span>
                              </button>
                              <button
                                type="button"
                                className={home.flashAddCartBtn}
                                disabled={
                                  cartActionLoading || !product.canPurchase
                                }
                                onClick={() =>
                                  void handleAddToCart(product.productId)
                                }
                              >
                                <ShoppingCart size={16} aria-hidden="true" />
                                <span>Thêm vào giỏ</span>
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className={ui.productGrid}>
                    {flashDealProducts.map((product, idx) => (
                      <StorefrontProductCard
                        key={product.productId}
                        product={product}
                        promotion={promotionByProductId.get(product.productId)}
                        index={idx}
                        href={`/product-detail/${product.productId}?backTo=${encodeURIComponent("/dashboard")}`}
                        pending={cartActionLoading}
                        onAdd={() => handleAddToCart(product.productId)}
                        onBuyNow={() => handleBuyNow(product)}
                      />
                    ))}
                  </div>
                )}
              </div>
            </section>
          ) : null}

          {/* 4. Main Commercial Supermarket Shelf with Live Category Filter Tabs & Quick Sort */}
          <section className={home.shelfSection} aria-label="Kệ hàng tươi sống">
            <div className={home.shelfTopBar}>
              <div>
                <h2 className={home.shelfTitle}>Kệ hàng tươi sống hôm nay</h2>
                <p className={home.shelfSub}>
                  Chọn lọc nhanh theo danh mục — thêm giỏ hoặc mua ngay 1 chạm
                </p>
              </div>

              <div className={home.sortPills} role="group" aria-label="Sắp xếp">
                {(
                  [
                    { key: "newest", label: "Mới về" },
                    { key: "price_asc", label: "Giá tốt" },
                    { key: "rating", label: "Đánh giá cao" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={shelfSort === item.key}
                    className={`${home.sortPill}${shelfSort === item.key ? ` ${home.sortPillActive}` : ""}`}
                    onClick={() => setShelfSort(item.key)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {!loadingProducts && products.length > 0 ? (
              <div
                className={home.filterTabs}
                role="tablist"
                aria-label="Lọc kệ hàng theo danh mục"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeShelfTab === "all"}
                  className={`${home.filterTab}${activeShelfTab === "all" ? ` ${home.filterTabActive}` : ""}`}
                  onClick={() => setSelectedShelfTab("all")}
                >
                  Tất cả ({products.length})
                </button>
                {flashDealProducts.length > 0 ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeShelfTab === "deals"}
                    className={`${home.filterTab}${activeShelfTab === "deals" ? ` ${home.filterTabActive}` : ""}`}
                    onClick={() => setSelectedShelfTab("deals")}
                  >
                    Đang giảm giá ({flashDealProducts.length})
                  </button>
                ) : null}
                {shelfCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={activeShelfTab === cat.id}
                    className={`${home.filterTab}${activeShelfTab === cat.id ? ` ${home.filterTabActive}` : ""}`}
                    onClick={() => setSelectedShelfTab(cat.id)}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            ) : null}

            {loadingProducts ? (
              <div className={ui.productGrid} aria-busy="true">
                {Array.from({ length: 8 }).map((_, idx) => (
                  <div key={idx} className={ui.skeletonCard}>
                    <div className={`${ui.skeletonMedia} ${ui.shimmer}`} />
                    <div className={`${ui.skeletonLine} ${ui.shimmer}`} />
                    <div
                      className={`${ui.skeletonLine} ${ui.skeletonLineShort} ${ui.shimmer}`}
                    />
                  </div>
                ))}
              </div>
            ) : productsError ? (
              <p className={`${ui.state} ${ui.error}`}>{productsError}</p>
            ) : shelfProducts.length === 0 ? (
              <p className={ui.state}>
                Chưa có sản phẩm phù hợp. Hãy thử danh mục hoặc từ khóa khác.
              </p>
            ) : (
              <>
                <div className={ui.productGrid}>
                  {shelfProducts.map((product, idx) => (
                    <StorefrontProductCard
                      key={product.productId}
                      product={product}
                      promotion={promotionByProductId.get(product.productId)}
                      index={idx}
                      href={`/product-detail/${product.productId}?backTo=${encodeURIComponent("/dashboard")}`}
                      pending={cartActionLoading}
                      onAdd={() => handleAddToCart(product.productId)}
                      onBuyNow={() => handleBuyNow(product)}
                    />
                  ))}
                </div>

                <div className={home.shelfFooter}>
                  <Link href={allProductsHref} className={home.viewAllBtn}>
                    <span>Xem toàn bộ sản phẩm tại cửa hàng</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </div>
              </>
            )}
          </section>

          {/* 5. Trust & Storefront Services Bar */}
          <section className={home.trustBar} aria-label="Cam kết và tiện ích">
            <Link href="/profile/scan-batch" className={home.trustCard}>
              <span className={home.trustIcon} aria-hidden="true">
                <ScanLine size={20} />
              </span>
              <div>
                <strong>Truy xuất nguồn gốc QR</strong>
                <small>Minh bạch nông trại & ngày thu hoạch từng lô</small>
              </div>
            </Link>
            <Link href="/subscriptions" className={home.trustCard}>
              <span className={home.trustIcon} aria-hidden="true">
                <CalendarClock size={20} />
              </span>
              <div>
                <strong>Đặt giao định kỳ tiện lợi</strong>
                <small>Nhắc lịch theo tuần/tháng, tạm dừng 1 chạm</small>
              </div>
            </Link>
            <Link href="/orders" className={home.trustCard}>
              <span className={home.trustIcon} aria-hidden="true">
                <Truck size={20} />
              </span>
              <div>
                <strong>Giao nhanh nội vùng</strong>
                <small>Theo dõi đơn trực tiếp, kiểm hàng trước khi trả</small>
              </div>
            </Link>
            <Link href="/ai/recipes" className={home.trustCard}>
              <span className={home.trustIcon} aria-hidden="true">
                <Sparkles size={20} />
              </span>
              <div>
                <strong>Trợ lý thực đơn AI</strong>
                <small>Gợi ý món ngon ngay từ nguyên liệu trong bếp</small>
              </div>
            </Link>
          </section>
        </main>
      </div>
    </div>
  );
};

export default Dashboard;
