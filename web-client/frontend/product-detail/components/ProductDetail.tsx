"use client";

import { storeFetch } from "@/lib/stores/store-fetch";
import {
  selectedStoreId,
  STORE_CHANGE_EVENT,
} from "@/lib/stores/store-selection";
import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Award,
  CalendarCheck2,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Leaf,
  MapPin,
  Maximize2,
  PackageCheck,
  QrCode,
  Share2,
  ShoppingBag,
  Sparkles,
  Sprout,
  Star,
  X,
  Zap,
} from "lucide-react";
import { useCartUiStore } from "@/lib/stores/cartUiStore";
import { useQuickCheckoutStore } from "@/lib/stores/quickCheckoutStore";
import { acquireBodyScrollLock } from "../../shared/body-scroll-lock";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import {
  computeDiscountedPrice,
  formatPromotionBadge,
  pickBestCheckoutPromotion,
  StorefrontArt,
  type ProductPromotionSummary,
} from "../../shared/components/StorefrontProductCard";
import { splitPhotoCredits } from "../../shared/photo-credits";
import styles from "./ProductDetail.module.css";
import PurchaseModeSelector from "./PurchaseModeSelector";
import SubscriptionModal from "./SubscriptionModal";
import GroupPurchaseModal from "./GroupPurchaseModal";
import { getSafeInternalHref } from "../../shared/safe-internal-href";
import { useAuthStore } from "@/lib/stores/authStore";

type ProductBrowseItem = {
  productId: string;
  name: string;
  unit?: string | null;
  description?: string | null;
  imageUrl: string | null;
  categoryId: string | null;
  categoryName: string | null;
  price: number | null;
  isAvailable: boolean;
};

type ActivePromotion = ProductPromotionSummary & {
  product_id: string;
};

type BatchOriginSummary = {
  supplier_name: string | null;
  production_location: string | null;
  harvest_date: string;
  expire_date: string;
  certification: string | null;
};

type ProductsResponse = {
  page: number;
  limit: number;
  total: number;
  items: ProductBrowseItem[];
};

type ProductDetailData = {
  productId: string;
  name: string;
  unit?: string | null;
  description: string | null;
  nutrition: string | null;
  images: string[];
  availablePrice: number | null;
  category: {
    id: string | null;
    name: string | null;
  };
  inventory: {
    status: "in_stock" | "out_of_stock" | "expired";
    totalAvailable: number;
    totalReserved: number;
    hasSellableBatch: boolean;
    totalQuantity: number;
  };
  batches: Array<{
    batchId: string;
    status: "available" | "expired" | "sold_out";
    expireDate: string;
    quantity: number;
    available: number;
    reserved: number;
    isSellable: boolean;
  }>;
  supplier: {
    id: string | null;
    certification: string | null;
  };
};

type ReviewItem = {
  reviewId: string;
  userId: string;
  userName: string;
  userImageUrl: string | null;
  productId: string;
  rating: number;
  comment: string | null;
  createdAt: string;
};

type ReviewsResponse = {
  total: number;
  items: ReviewItem[];
};

function buildStars(rating: number): string {
  return `${"★".repeat(rating)}${"☆".repeat(Math.max(0, 5 - rating))}`;
}

type ProductDetailProps = {
  productId?: string;
  backHref?: string;
};

function formatPrice(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "Liên hệ";
  }

  return `${new Intl.NumberFormat("vi-VN").format(Math.round(value))}đ`;
}

function formatExpiryShort(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function toMidnightTimestamp(value: string): number {
  const date = new Date(`${value}T00:00:00`);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function todayMidnightTimestamp(): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today.getTime();
}

function formatDaysRemaining(isoDate: string): string | null {
  const target = toMidnightTimestamp(isoDate);
  if (Number.isNaN(target)) return null;
  const diffDays = Math.round(
    (target - todayMidnightTimestamp()) / (1000 * 60 * 60 * 24),
  );
  if (diffDays < 0) return null;
  if (diffDays === 0) return "HSD hôm nay";
  if (diffDays <= 60) return `Còn ${diffDays} ngày`;
  return null;
}

/** Split nutrition into visual pills ONLY when it's genuinely a concise list; keep prose intact. */
function parseNutritionChips(raw: string | null): string[] | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parts = trimmed
    .split(/[,;•|\n]+/)
    .map((part) => part.trim().replace(/^[-–—]\s*/, ""))
    .filter(Boolean);
  if (parts.length < 2 || parts.length > 8) return null;
  if (parts.some((part) => part.length > 42)) return null;
  return parts;
}

export default function ProductDetail({
  productId,
  backHref,
}: ProductDetailProps) {
  const router = useRouter();
  const [quantity, setQuantity] = useState(1);
  const routerUser = useAuthStore((state) => state.user);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const [product, setProduct] = useState<ProductDetailData | null>(null);
  const [relatedProducts, setRelatedProducts] = useState<ProductBrowseItem[]>(
    [],
  );
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState(Boolean(productId));
  const [error, setError] = useState<string | null>(null);
  const [storeRevision, setStoreRevision] = useState(0);
  const [cartActionLoading, setCartActionLoading] = useState(false);
  const [buyNowLoading, setBuyNowLoading] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const applyCartSnapshot = useCartUiStore((state) => state.applyCartSnapshot);
  const showToast = useCartUiStore((state) => state.showToast);
  const openQuickCheckout = useQuickCheckoutStore(
    (state) => state.openQuickCheckout,
  );
  const [purchaseMode, setPurchaseMode] = useState<
    "cart" | "subscription" | "group"
  >("cart");
  const [showSubscriptionModal, setShowSubscriptionModal] = useState(false);
  const [showGroupPurchaseModal, setShowGroupPurchaseModal] = useState(false);
  const [mobileOptionsSheetOpen, setMobileOptionsSheetOpen] = useState(false);

  useEffect(() => {
    if (!mobileOptionsSheetOpen) return;
    const release = acquireBodyScrollLock();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOptionsSheetOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      release();
    };
  }, [mobileOptionsSheetOpen]);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [selectedStarFilter, setSelectedStarFilter] = useState<number | null>(
    null,
  );
  const [showDesktopSticky, setShowDesktopSticky] = useState(false);
  const [productPromotions, setProductPromotions] = useState<ActivePromotion[]>(
    [],
  );
  const [batchOrigin, setBatchOrigin] = useState<BatchOriginSummary | null>(
    null,
  );

  const buyBoxSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const refresh = () => setStoreRevision((current) => current + 1);
    window.addEventListener(STORE_CHANGE_EVENT, refresh);
    return () => window.removeEventListener(STORE_CHANGE_EVENT, refresh);
  }, []);

  useEffect(() => {
    const sentinel = buyBoxSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setShowDesktopSticky(
          !entry.isIntersecting && entry.boundingClientRect.top < 0,
        );
      },
      { threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [product?.productId]);

  useEffect(() => {
    if (!productId) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();

    const loadProduct = async () => {
      setProduct(null);
      setRelatedProducts([]);
      setReviews([]);
      setQuantity(1);
      setActiveImageIndex(0);
      setSelectedStarFilter(null);
      setBatchOrigin(null);
      setLoading(true);
      setError(null);

      try {
        const detailResponse = await storeFetch(
          `/api/products/${encodeURIComponent(productId)}`,
          { signal: controller.signal },
        );
        const detailData = (await detailResponse.json()) as
          | ProductDetailData
          | { error?: string };

        if (!detailResponse.ok) {
          const message =
            typeof detailData === "object" &&
            detailData &&
            "error" in detailData
              ? String(detailData.error ?? "")
              : "";
          throw new Error(message || "Không thể tải chi tiết sản phẩm.");
        }

        const resolvedDetail = detailData as ProductDetailData;
        setProduct(resolvedDetail);

        if (resolvedDetail.category.id) {
          const relatedResponse = await storeFetch(
            `/api/products?categoryId=${encodeURIComponent(resolvedDetail.category.id)}&sort=newest&limit=6`,
            { signal: controller.signal },
          );
          if (relatedResponse.ok) {
            const relatedData = (await relatedResponse.json()) as ProductsResponse;
            setRelatedProducts(
              (relatedData.items ?? []).filter(
                (item) => item.productId !== resolvedDetail.productId,
              ),
            );
          }
        } else {
          setRelatedProducts([]);
        }

        const reviewsResponse = await fetch(
          `/api/reviews?productId=${encodeURIComponent(resolvedDetail.productId)}&limit=10`,
          { signal: controller.signal },
        );
        if (reviewsResponse.ok) {
          const reviewsData = (await reviewsResponse.json()) as ReviewsResponse;
          setReviews(reviewsData.items ?? []);
        }
      } catch (requestError) {
        if ((requestError as Error).name === "AbortError") {
          return;
        }
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Không thể tải chi tiết sản phẩm.",
        );
      } finally {
        setLoading(false);
      }
    };

    void loadProduct();
    return () => controller.abort();
  }, [productId, storeRevision]);

  const productImages = useMemo(() => {
    return (product?.images ?? []).filter(
      (img): img is string => typeof img === "string" && img.trim().length > 0,
    );
  }, [product]);

  const safeImageIndex =
    activeImageIndex < productImages.length ? activeImageIndex : 0;
  const heroImage = productImages[safeImageIndex] ?? null;

  useEffect(() => {
    if (!lightboxOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setLightboxOpen(false);
      } else if (event.key === "ArrowRight" && productImages.length > 1) {
        setActiveImageIndex((idx) => (idx + 1) % productImages.length);
      } else if (event.key === "ArrowLeft" && productImages.length > 1) {
        setActiveImageIndex(
          (idx) => (idx - 1 + productImages.length) % productImages.length,
        );
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [lightboxOpen, productImages.length]);

  const sellableBatches = useMemo(() => {
    if (!product) return [];
    const today = todayMidnightTimestamp();
    return product.batches
      .filter(
        (batch) =>
          batch.status === "available" &&
          batch.available > 0 &&
          toMidnightTimestamp(batch.expireDate) >= today,
      )
      .sort(
        (a, b) =>
          toMidnightTimestamp(a.expireDate) - toMidnightTimestamp(b.expireDate),
      );
  }, [product]);

  const nearestExpiry = sellableBatches[0]?.expireDate ?? null;
  const nearestDaysLeft = nearestExpiry
    ? formatDaysRemaining(nearestExpiry)
    : null;
  const primaryBatchId = sellableBatches[0]?.batchId ?? null;
  const cleanUnit = product?.unit?.trim() || null;

  useEffect(() => {
    const store = selectedStoreId();
    if (!store || !productId) return;
    const controller = new AbortController();
    void fetch(`/api/promotions?storeId=${encodeURIComponent(store)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return { items: [] };
        return (await res.json()) as { items?: ActivePromotion[] };
      })
      .then((result) => {
        if (controller.signal.aborted) return;
        const matches = (result.items ?? []).filter(
          (p) => p.product_id === productId,
        );
        setProductPromotions(matches);
      })
      .catch(() => {
        if (!controller.signal.aborted) setProductPromotions([]);
      });
    return () => controller.abort();
  }, [productId, storeRevision]);

  const activePromotion = useMemo(
    () => pickBestCheckoutPromotion(productPromotions, primaryBatchId),
    [productPromotions, primaryBatchId],
  );

  useEffect(() => {
    if (!primaryBatchId) return;
    const controller = new AbortController();
    void fetch(
      `/api/traceability/batch/${encodeURIComponent(primaryBatchId)}`,
      { cache: "no-store", signal: controller.signal },
    )
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as BatchOriginSummary;
      })
      .then((result) => {
        if (!controller.signal.aborted) {
          setBatchOrigin(result);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setBatchOrigin(null);
      });
    return () => controller.abort();
  }, [primaryBatchId]);

  const averageRating = useMemo(() => {
    if (reviews.length === 0) return null;
    const sum = reviews.reduce(
      (total, review) => total + Number(review.rating ?? 0),
      0,
    );
    return sum / reviews.length;
  }, [reviews]);

  const starCounts = useMemo(() => {
    const counts: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    reviews.forEach((review) => {
      const rounded = Math.max(1, Math.min(5, Math.round(review.rating)));
      counts[rounded] = (counts[rounded] ?? 0) + 1;
    });
    return counts;
  }, [reviews]);

  const filteredReviews = useMemo(() => {
    if (selectedStarFilter === null) return reviews;
    return reviews.filter(
      (review) =>
        Math.max(1, Math.min(5, Math.round(review.rating))) ===
        selectedStarFilter,
    );
  }, [reviews, selectedStarFilter]);

  const resolvedName = product?.name ?? null;
  const resolvedDescription = product?.description ?? null;
  const { body: productDescription } = splitPhotoCredits(resolvedDescription);
  const resolvedNutrition = product?.nutrition?.trim() || null;
  const nutritionChips = useMemo(
    () => parseNutritionChips(resolvedNutrition),
    [resolvedNutrition],
  );
  const resolvedPrice = product ? formatPrice(product.availablePrice) : null;

  const effectiveAvailability = useMemo(() => {
    if (!product) {
      return {
        isExpired: false,
        canPurchase: false,
        warning: null as string | null,
      };
    }

    const today = todayMidnightTimestamp();
    const hasSellableUnexpiredBatch = product.batches.some(
      (batch) =>
        batch.status === "available" &&
        batch.available > 0 &&
        toMidnightTimestamp(batch.expireDate) >= today,
    );

    const allBatchesExpired =
      product.batches.length > 0 &&
      product.batches.every(
        (batch) =>
          batch.status === "expired" ||
          toMidnightTimestamp(batch.expireDate) < today,
      );

    const isExpired =
      product.inventory.status === "expired" || allBatchesExpired;
    const hasValidPrice =
      product.availablePrice !== null &&
      Number.isFinite(product.availablePrice) &&
      product.availablePrice > 0;
    const canPurchase =
      !isExpired && hasSellableUnexpiredBatch && hasValidPrice;

    let warning: string | null = null;
    if (isExpired) {
      warning = "Sản phẩm này đã hết hạn, hiện không thể mua.";
    } else if (!hasSellableUnexpiredBatch) {
      warning = "Sản phẩm hiện đã hết hàng. Bạn vui lòng quay lại sau nhé.";
    } else if (!hasValidPrice) {
      warning = "Giá bán đang được cập nhật. Bạn vui lòng quay lại sau nhé.";
    }

    return { isExpired, canPurchase, warning };
  }, [product]);

  const resolvedCategoryName = product?.category.name ?? null;
  const ratingText = averageRating === null ? "0.0" : averageRating.toFixed(1);

  const handleShare = async () => {
    if (typeof window === "undefined") return;
    const shareUrl = window.location.href;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setShareCopied(true);
        window.setTimeout(() => setShareCopied(false), 2000);
      }
    } catch {
      // Clipboard unavailable in insecure context; silently ignore.
    }
  };

  useEffect(() => {
    if (!justAdded) return;
    const timer = window.setTimeout(() => setJustAdded(false), 1500);
    return () => window.clearTimeout(timer);
  }, [justAdded]);

  const postCartItem = async (itemQuantity: number) => {
    if (!productId) {
      throw new Error("Không xác định được sản phẩm để thêm vào giỏ hàng.");
    }
    if (!isAuthenticated || !routerUser?.user_id) {
      throw new Error("AUTH_REQUIRED");
    }
    const response = await storeFetch("/api/cart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: routerUser.user_id,
        productId,
        quantity: itemQuantity,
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
  };

  const showAuthRequiredToast = (description: string) => {
    showToast({
      tone: "error",
      title: "Cần đăng nhập",
      description,
      actionLabel: "Đăng nhập",
      actionHref: "/login",
    });
  };

  const handleAddToCart = async () => {
    if (!effectiveAvailability.canPurchase) {
      showToast({
        tone: "error",
        title: "Không thể thêm vào giỏ",
        description:
          effectiveAvailability.warning ?? "Sản phẩm hiện không thể mua.",
      });
      return;
    }

    setJustAdded(false);
    setCartActionLoading(true);
    try {
      await postCartItem(quantity);
      setJustAdded(true);
      showToast({
        tone: "success",
        title: "Đã thêm vào giỏ hàng",
        description: `${quantity}${cleanUnit ? ` ${cleanUnit}` : ""} ${resolvedName ?? "sản phẩm"}`,
        imageUrl: heroImage,
        actionLabel: "Xem giỏ hàng",
        actionHref: "/cart",
      });
    } catch (requestError) {
      const msg =
        requestError instanceof Error
          ? requestError.message
          : "Không thể thêm sản phẩm vào giỏ hàng.";
      if (msg === "AUTH_REQUIRED") {
        showAuthRequiredToast(
          "Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng.",
        );
      } else {
        showToast({
          tone: "error",
          title: "Không thể thêm vào giỏ",
          description: msg,
        });
      }
    } finally {
      setCartActionLoading(false);
    }
  };

  const handleBuyNow = () => {
    if (!effectiveAvailability.canPurchase || !product) {
      showToast({
        tone: "error",
        title: "Không thể mua ngay",
        description:
          effectiveAvailability.warning ?? "Sản phẩm hiện không thể mua.",
      });
      return;
    }

    if (!isAuthenticated || !routerUser?.user_id) {
      showAuthRequiredToast("Vui lòng đăng nhập để mua sản phẩm này.");
      return;
    }

    const basePrice = product.availablePrice;
    if (basePrice === null || !Number.isFinite(basePrice) || basePrice <= 0) {
      showToast({
        tone: "error",
        title: "Không thể mua ngay",
        description: "Giá bán đang được cập nhật. Bạn vui lòng quay lại sau nhé.",
      });
      return;
    }

    const discounted = computeDiscountedPrice(basePrice, activePromotion);
    const availableMax = Math.max(1, product.inventory.totalAvailable || 1);

    setBuyNowLoading(false);
    openQuickCheckout({
      productId: product.productId,
      name: product.name,
      unit: cleanUnit,
      imageUrl: heroImage,
      unitPrice: discounted ?? basePrice,
      originalPrice: discounted !== null ? basePrice : null,
      discountPercent:
        discounted !== null && activePromotion?.discount_type === "percentage"
          ? activePromotion.discount_value
          : null,
      maxQuantity: availableMax,
      initialQuantity: Math.min(quantity, availableMax),
    });
  };

  const handleSubscription = async (frequency: string) => {
    if (!productId || !isAuthenticated || !routerUser?.user_id) {
      showAuthRequiredToast("Vui lòng đăng nhập để đặt lịch mua định kỳ.");
      return;
    }

    setCartActionLoading(true);
    try {
      const response = await storeFetch("/api/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: routerUser.user_id,
          productId,
          frequency,
        }),
      });

      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error || "Không thể đặt lịch mua định kỳ.");
      }

      try {
        await postCartItem(quantity);
        showToast({
          tone: "success",
          title: "Đã đặt lịch mua định kỳ",
          description: `Đã thêm ${resolvedName ?? "sản phẩm"} vào giỏ hàng.`,
          imageUrl: heroImage,
          actionLabel: "Xem giỏ hàng",
          actionHref: "/cart",
        });
      } catch (cartError) {
        showToast({
          tone: "success",
          title: "Đã đặt lịch mua định kỳ",
          description:
            cartError instanceof Error
              ? `Chưa thể tự thêm vào giỏ: ${cartError.message}`
              : "Lịch giao định kỳ đã được lưu.",
          actionLabel: "Quản lý lịch",
          actionHref: "/subscriptions",
        });
      }

      setPurchaseMode("cart");
    } catch (requestError) {
      showToast({
        tone: "error",
        title: "Không thể đặt lịch",
        description:
          requestError instanceof Error
            ? requestError.message
            : "Không thể đặt lịch mua định kỳ.",
      });
    } finally {
      setCartActionLoading(false);
    }
  };

  const handleGroupPurchase = async (groupId: string, joinQuantity: number) => {
    if (!isAuthenticated || !routerUser?.user_id) {
      showAuthRequiredToast("Vui lòng đăng nhập để tham gia mua chung.");
      return;
    }
    setCartActionLoading(true);
    try {
      const response = await storeFetch("/api/group-purchases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: routerUser.user_id,
          groupId,
          quantity: joinQuantity,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error || "Không thể tham gia mua chung.");
      }
      showToast({
        tone: "success",
        title: "Tham gia mua chung thành công",
        description: resolvedName ?? "Đơn mua chung đã được ghi nhận.",
      });
      setPurchaseMode("cart");
    } catch (requestError) {
      showToast({
        tone: "error",
        title: "Không thể tham gia mua chung",
        description:
          requestError instanceof Error
            ? requestError.message
            : "Không thể tham gia mua chung.",
      });
    } finally {
      setCartActionLoading(false);
    }
  };

  const handlePurchaseAction = () => {
    if (!effectiveAvailability.canPurchase) {
      showToast({
        tone: "error",
        title: "Sản phẩm hiện không thể mua",
        description:
          effectiveAvailability.warning ?? "Sản phẩm hiện không thể mua.",
      });
      return;
    }
    if (purchaseMode === "subscription") {
      setShowSubscriptionModal(true);
    } else if (purchaseMode === "group") {
      setShowGroupPurchaseModal(true);
    } else {
      void handleAddToCart();
    }
  };

  const handleCreateGroup = () => {
    setShowGroupPurchaseModal(false);
    router.push("/group-purchase/create");
  };

  const fallbackBackHref = product?.category.id
    ? `/category-products/${encodeURIComponent(product.category.id)}?name=${encodeURIComponent(product.category.name ?? "Danh mục")}`
    : "/dashboard";
  const safeBackHref = getSafeInternalHref(backHref, fallbackBackHref);

  if (!productId) {
    return (
      <div className={styles.page} data-gp-storefront-catalog>
        <div className={styles.container}>
          <StorefrontPageHeader
            title="Chi tiết sản phẩm"
            backHref="/dashboard"
            backLabel="Quay lại"
          />
          <main className={styles.empty}>
            <h2 className={styles.sectionTitle}>Không tìm thấy sản phẩm</h2>
            <p className={styles.detailText}>
              Vui lòng quay lại và chọn một sản phẩm khác.
            </p>
            <Link href="/dashboard" className={styles.emptyLink}>
              Quay lại Trang chủ
            </Link>
          </main>
        </div>
      </div>
    );
  }

  const discountedUnitPrice = computeDiscountedPrice(
    product?.availablePrice ?? null,
    activePromotion,
  );
  const promoBadgeText = formatPromotionBadge(activePromotion);
  const effectiveUnitPrice =
    discountedUnitPrice ?? product?.availablePrice ?? null;

  const liveTotalText =
    effectiveUnitPrice !== null && Number.isFinite(effectiveUnitPrice)
      ? formatPrice(effectiveUnitPrice * quantity)
      : null;

  const actionBusy = cartActionLoading || buyNowLoading;

  const primaryCtaText = cartActionLoading
    ? "Đang thêm..."
    : justAdded && purchaseMode === "cart"
      ? "Đã thêm vào giỏ"
      : purchaseMode === "subscription"
        ? "Đặt lịch mua định kỳ"
        : purchaseMode === "group"
          ? "Tham gia mua chung"
          : "Thêm vào giỏ hàng";

  const hasOriginSection = Boolean(
    batchOrigin ||
      product?.supplier.certification?.trim() ||
      sellableBatches.length > 0,
  );

  const hasLongDescription = Boolean(
    productDescription && productDescription.length > 110,
  );

  return (
    <div
      className={styles.page}
      data-gp-storefront-catalog
      data-gp-product-detail
    >
      {product ? (
        <div
          className={`${styles.desktopStickyBar}${showDesktopSticky ? ` ${styles.desktopStickyBarVisible}` : ""}`}
          aria-hidden={!showDesktopSticky}
        >
          <div className={styles.desktopStickyInner}>
            <div className={styles.desktopStickyProduct}>
              <div className={styles.desktopStickyThumb}>
                <StorefrontArt
                  name={resolvedName ?? "Sản phẩm"}
                  imageUrl={heroImage}
                />
              </div>
              <div style={{ minWidth: 0 }}>
                <p className={styles.desktopStickyName}>{resolvedName}</p>
                <p className={styles.desktopStickyMeta}>
                  {effectiveUnitPrice !== null
                    ? formatPrice(effectiveUnitPrice)
                    : resolvedPrice}
                  {cleanUnit && effectiveUnitPrice !== null
                    ? ` / ${cleanUnit}`
                    : ""}
                  {quantity > 1 ? ` · ×${quantity}` : ""}
                </p>
              </div>
            </div>

            <div className={styles.desktopStickyActions}>
              {purchaseMode === "cart" ? (
                <>
                  <button
                    type="button"
                    className={`${styles.desktopStickySecondary}${justAdded ? ` ${styles.addButtonAdded}` : ""}`}
                    onClick={() => void handleAddToCart()}
                    disabled={actionBusy || !effectiveAvailability.canPurchase}
                    tabIndex={showDesktopSticky ? 0 : -1}
                  >
                    {justAdded ? (
                      <Check size={16} aria-hidden="true" />
                    ) : (
                      <ShoppingBag size={16} aria-hidden="true" />
                    )}
                    <span>{primaryCtaText}</span>
                  </button>
                  <button
                    type="button"
                    className={styles.desktopStickyCta}
                    onClick={() => void handleBuyNow()}
                    disabled={actionBusy || !effectiveAvailability.canPurchase}
                    tabIndex={showDesktopSticky ? 0 : -1}
                  >
                    <Zap size={16} aria-hidden="true" />
                    <span>{buyNowLoading ? "Đang chuyển..." : "Mua ngay"}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={styles.desktopStickyCta}
                  onClick={() => void handlePurchaseAction()}
                  disabled={actionBusy || !effectiveAvailability.canPurchase}
                  tabIndex={showDesktopSticky ? 0 : -1}
                >
                  <ShoppingBag size={16} aria-hidden="true" />
                  <span>{primaryCtaText}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <div className={styles.container}>
        <StorefrontPageHeader
          title="Chi tiết sản phẩm"
          backHref={safeBackHref}
          backLabel="Quay lại"
          action={
            product ? (
              <button
                type="button"
                className={styles.mobileHeaderShareBtn}
                onClick={() => void handleShare()}
                aria-label="Chia sẻ sản phẩm"
              >
                {shareCopied ? (
                  <>
                    <Check size={14} aria-hidden="true" />
                    <span>Đã chép</span>
                  </>
                ) : (
                  <>
                    <Share2 size={14} aria-hidden="true" />
                    <span>Chia sẻ</span>
                  </>
                )}
              </button>
            ) : undefined
          }
        />

        <main className={styles.mainContent}>
          {product ? (
            <div className={styles.topUtilityRow}>
              <nav aria-label="Đường dẫn">
                <ol className={styles.breadcrumb}>
                  <li>
                    <Link href="/dashboard" className={styles.breadcrumbLink}>
                      Trang chủ
                    </Link>
                  </li>
                  {resolvedCategoryName ? (
                    <>
                      <li className={styles.breadcrumbSep} aria-hidden="true">
                        <ChevronRight size={14} />
                      </li>
                      <li>
                        {product.category.id ? (
                          <Link
                            href={`/category-products/${encodeURIComponent(product.category.id)}?name=${encodeURIComponent(resolvedCategoryName)}`}
                            className={styles.breadcrumbLink}
                          >
                            {resolvedCategoryName}
                          </Link>
                        ) : (
                          <span>{resolvedCategoryName}</span>
                        )}
                      </li>
                    </>
                  ) : null}
                  <li className={styles.breadcrumbSep} aria-hidden="true">
                    <ChevronRight size={14} />
                  </li>
                  <li
                    className={styles.breadcrumbCurrent}
                    aria-current="page"
                  >
                    {resolvedName}
                  </li>
                </ol>
              </nav>

              <button
                type="button"
                className={styles.shareButton}
                onClick={() => void handleShare()}
              >
                {shareCopied ? (
                  <>
                    <Check size={14} aria-hidden="true" />
                    <span>Đã sao chép</span>
                  </>
                ) : (
                  <>
                    <Share2 size={14} aria-hidden="true" />
                    <span>Chia sẻ</span>
                  </>
                )}
              </button>
            </div>
          ) : null}

          {loading && (
            <p className={styles.detailText} role="status">
              Đang tải chi tiết sản phẩm...
            </p>
          )}
          {!loading && error && (
            <p className={styles.warningText} role="alert">
              {error}
            </p>
          )}

          <div className={styles.detailGrid}>
            <div className={styles.galleryColumn}>
              <figure className={styles.gallery} aria-label="Hình ảnh sản phẩm">
                <div
                  className={`${styles.heroImage}${heroImage ? ` ${styles.heroImageClickable}` : ""}`}
                  onClick={() => {
                    if (heroImage) setLightboxOpen(true);
                  }}
                >
                  <StorefrontArt
                    name={resolvedName ?? "Sản phẩm"}
                    imageUrl={heroImage}
                  />
                  <div className={styles.heroBadgeRow}>
                    {product?.supplier.certification?.trim() ? (
                      <span className={styles.certBadge}>
                        <Award size={14} aria-hidden="true" />
                        <span>{product.supplier.certification.trim()}</span>
                      </span>
                    ) : (
                      <span />
                    )}
                    {product && !effectiveAvailability.canPurchase ? (
                      <span className={styles.soldOutOverlayBadge}>
                        Tạm hết
                      </span>
                    ) : null}
                  </div>
                  {heroImage ? (
                    <button
                      type="button"
                      className={styles.zoomHintButton}
                      onClick={(event) => {
                        event.stopPropagation();
                        setLightboxOpen(true);
                      }}
                      aria-label="Phóng to hình ảnh sản phẩm"
                    >
                      <Maximize2 size={14} aria-hidden="true" />
                      <span>Phóng to</span>
                    </button>
                  ) : null}
                </div>
              </figure>

              {productImages.length > 1 ? (
                <div
                  className={styles.thumbStrip}
                  role="group"
                  aria-label="Chọn ảnh sản phẩm"
                >
                  {productImages.map((imgUrl, idx) => (
                    <button
                      key={`${imgUrl}-${idx}`}
                      type="button"
                      className={`${styles.thumbButton}${safeImageIndex === idx ? ` ${styles.thumbButtonActive}` : ""}`}
                      onClick={() => setActiveImageIndex(idx)}
                      aria-label={`Xem ảnh ${idx + 1}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={imgUrl} alt="" />
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <section
              className={styles.detailCard}
              aria-label="Thông tin mua sản phẩm"
            >
              <div className={styles.detailHeader}>
                <div className={styles.categoryRow}>
                  {resolvedCategoryName ? (
                    product?.category.id ? (
                      <Link
                        href={`/category-products/${encodeURIComponent(product.category.id)}?name=${encodeURIComponent(resolvedCategoryName)}`}
                        className={styles.categoryPill}
                      >
                        {resolvedCategoryName}
                      </Link>
                    ) : (
                      <span className={styles.categoryPill}>
                        {resolvedCategoryName}
                      </span>
                    )
                  ) : (
                    <span />
                  )}
                </div>

                <h2 className={styles.detailName}>
                  {resolvedName ??
                    (loading ? "Đang tải..." : "Sản phẩm chưa cập nhật")}
                </h2>

                <div className={styles.productMeta}>
                  {product ? (
                    <span
                      className={`${styles.stock}${
                        !effectiveAvailability.canPurchase
                          ? ` ${styles.stockUnavailable}`
                          : ""
                      }`}
                    >
                      <span className={styles.stockDot} aria-hidden="true" />
                      <span>
                        {effectiveAvailability.canPurchase
                          ? "Còn hàng"
                          : "Hiện chưa thể mua"}
                      </span>
                    </span>
                  ) : null}

                  <a
                    href="#product-reviews"
                    className={styles.ratingJumpLink}
                  >
                    <Star
                      size={15}
                      className={
                        averageRating !== null ? styles.starGold : undefined
                      }
                      aria-hidden="true"
                    />
                    <span>
                      {loading
                        ? "Đang tải"
                        : averageRating === null
                          ? "Chưa có đánh giá"
                          : `${ratingText} (${reviews.length} đánh giá)`}
                    </span>
                  </a>
                </div>
              </div>

              <div className={styles.priceBlock}>
                <div>
                  <div className={styles.priceLabelRow}>
                    <p className={styles.priceLabel}>
                      {promoBadgeText ? "Giá ưu đãi" : "Giá bán"}
                    </p>
                    {promoBadgeText ? (
                      <span className={styles.promoPill}>{promoBadgeText}</span>
                    ) : null}
                  </div>
                  <div className={styles.priceMainRow}>
                    <p className={styles.priceText}>
                      {effectiveUnitPrice !== null
                        ? formatPrice(effectiveUnitPrice)
                        : resolvedPrice ?? (loading ? "Đang tải..." : "Liên hệ")}
                    </p>
                    {cleanUnit && effectiveUnitPrice !== null ? (
                      <span className={styles.priceUnit}>/ {cleanUnit}</span>
                    ) : null}
                    {discountedUnitPrice !== null &&
                    product?.availablePrice !== null &&
                    product?.availablePrice !== undefined ? (
                      <span className={styles.originalPriceDetail}>
                        {formatPrice(product.availablePrice)}
                      </span>
                    ) : null}
                  </div>
                  {activePromotion?.end_at ? (
                    <p className={styles.promoExpiryNote}>
                      Ưu đãi áp dụng đến{" "}
                      {new Date(activePromotion.end_at).toLocaleDateString(
                        "vi-VN",
                      )}
                    </p>
                  ) : null}
                </div>
                {effectiveAvailability.canPurchase &&
                quantity > 1 &&
                liveTotalText ? (
                  <p className={styles.subtotalHint}>
                    Tạm tính (×{quantity}): {liveTotalText}
                  </p>
                ) : null}
              </div>

              {product &&
              (product.inventory.totalAvailable > 0 ||
                nearestExpiry ||
                batchOrigin?.supplier_name ||
                product.supplier.certification?.trim()) ? (
                <div className={styles.highlightsGrid}>
                  {product.inventory.totalAvailable > 0 ? (
                    <div className={styles.highlightItem}>
                      <span className={styles.highlightIcon} aria-hidden="true">
                        <PackageCheck size={17} />
                      </span>
                      <div className={styles.highlightCopy}>
                        <span className={styles.highlightLabel}>Sẵn tại kho</span>
                        <span className={styles.highlightValue}>
                          Còn {product.inventory.totalAvailable} sản phẩm
                        </span>
                      </div>
                    </div>
                  ) : null}

                  {nearestExpiry ? (
                    <div className={styles.highlightItem}>
                      <span className={styles.highlightIcon} aria-hidden="true">
                        <CalendarCheck2 size={17} />
                      </span>
                      <div className={styles.highlightCopy}>
                        <span className={styles.highlightLabel}>
                          {nearestDaysLeft
                            ? `HSD · ${nearestDaysLeft}`
                            : "Hạn dùng lô hiện bán"}
                        </span>
                        <span className={styles.highlightValue}>
                          {formatExpiryShort(nearestExpiry)}
                        </span>
                      </div>
                    </div>
                  ) : null}

                  {batchOrigin?.supplier_name ? (
                    <div className={styles.highlightItem}>
                      <span className={styles.highlightIcon} aria-hidden="true">
                        <MapPin size={17} />
                      </span>
                      <div className={styles.highlightCopy}>
                        <span className={styles.highlightLabel}>
                          Nhà cung cấp
                        </span>
                        <span className={styles.highlightValue}>
                          {batchOrigin.supplier_name}
                        </span>
                      </div>
                    </div>
                  ) : product.supplier.certification?.trim() ? (
                    <div className={styles.highlightItem}>
                      <span className={styles.highlightIcon} aria-hidden="true">
                        <Award size={17} />
                      </span>
                      <div className={styles.highlightCopy}>
                        <span className={styles.highlightLabel}>
                          Chứng nhận
                        </span>
                        <span className={styles.highlightValue}>
                          {product.supplier.certification.trim()}
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className={styles.desktopInlinePurchaseControls}>
                <div className={styles.quantityRow}>
                  <p className={styles.quantityLabel}>Số lượng</p>
                  <div className={styles.quantityControl}>
                    <button
                      type="button"
                      className={styles.quantityButton}
                      onClick={() =>
                        setQuantity((value) => Math.max(1, value - 1))
                      }
                      disabled={quantity <= 1}
                      aria-label="Giảm số lượng"
                    >
                      −
                    </button>
                    <div
                      className={styles.quantityValue}
                      aria-live="polite"
                      aria-label="Số lượng đã chọn"
                    >
                      {quantity}
                    </div>
                    <button
                      type="button"
                      className={styles.quantityButton}
                      onClick={() =>
                        setQuantity((value) =>
                          Math.min(
                            value + 1,
                            Math.max(1, product?.inventory.totalAvailable ?? 1),
                          ),
                        )
                      }
                      disabled={
                        !product || quantity >= product.inventory.totalAvailable
                      }
                      aria-label="Tăng số lượng"
                    >
                      +
                    </button>
                  </div>
                </div>

                <PurchaseModeSelector
                  currentMode={purchaseMode}
                  onModeChange={setPurchaseMode}
                />
              </div>

              {effectiveAvailability.warning ? (
                <div className={styles.warningBox}>
                  <p className={styles.warningText}>
                    {effectiveAvailability.warning}
                  </p>
                </div>
              ) : null}

              <div ref={buyBoxSentinelRef}>
                <div
                  className={styles.purchaseActions}
                  data-gp-purchase-actions
                >
                  <div className={styles.ctaRow}>
                    {effectiveAvailability.canPurchase ? (
                      <button
                        type="button"
                        className={styles.mobileBarSummary}
                        aria-expanded={mobileOptionsSheetOpen}
                        aria-label={
                          mobileOptionsSheetOpen
                            ? "Thu gọn tùy chọn mua hàng"
                            : "Mở tùy chọn số lượng và đặt định kỳ"
                        }
                        onClick={() =>
                          setMobileOptionsSheetOpen((prev) => !prev)
                        }
                      >
                        <span className={styles.mobileBarLabel}>
                          <span>Tạm tính (×{quantity})</span>
                          <ChevronUp
                            size={14}
                            className={`${styles.mobileBarChevron}${mobileOptionsSheetOpen ? ` ${styles.mobileBarChevronOpen}` : ""}`}
                            aria-hidden="true"
                          />
                        </span>
                        <span className={styles.mobileBarPrice}>
                          {liveTotalText ?? resolvedPrice ?? "Chọn mua"}
                        </span>
                      </button>
                    ) : null}

                    {!effectiveAvailability.canPurchase ? (
                      <button
                        type="button"
                        className={styles.addButton}
                        disabled
                      >
                        <span>Sản phẩm tạm hết hàng</span>
                      </button>
                    ) : purchaseMode === "cart" ? (
                      <div className={styles.ctaButtonsGroup}>
                        <button
                          type="button"
                          className={`${styles.addSecondaryButton}${justAdded ? ` ${styles.addButtonAdded}` : ""}`}
                          onClick={() => {
                            setMobileOptionsSheetOpen(false);
                            void handleAddToCart();
                          }}
                          disabled={
                            actionBusy || !effectiveAvailability.canPurchase
                          }
                          aria-busy={cartActionLoading}
                        >
                          {justAdded ? (
                            <Check size={17} aria-hidden="true" />
                          ) : (
                            <ShoppingBag size={17} aria-hidden="true" />
                          )}
                          <span>{primaryCtaText}</span>
                        </button>
                        <button
                          type="button"
                          className={styles.addButton}
                          onClick={() => {
                            setMobileOptionsSheetOpen(false);
                            void handleBuyNow();
                          }}
                          disabled={
                            actionBusy || !effectiveAvailability.canPurchase
                          }
                          aria-busy={buyNowLoading}
                        >
                          <Zap size={17} aria-hidden="true" />
                          <span>
                            {buyNowLoading ? "Đang chuyển..." : "Mua ngay"}
                          </span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className={styles.addButton}
                        onClick={() => {
                          setMobileOptionsSheetOpen(false);
                          void handlePurchaseAction();
                        }}
                        disabled={
                          actionBusy || !effectiveAvailability.canPurchase
                        }
                        aria-busy={cartActionLoading}
                      >
                        <ShoppingBag size={18} aria-hidden="true" />
                        <span>{primaryCtaText}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </div>

          {product ? (
            <section
              className={styles.bentoGrid}
              aria-label="Thông tin dinh dưỡng và nguồn gốc"
            >
              <article className={styles.bentoCard}>
                <div className={styles.bentoHeader}>
                  <div className={styles.bentoTitleWrap}>
                    <span className={styles.bentoIcon} aria-hidden="true">
                      <Leaf size={19} />
                    </span>
                    <div>
                      <h3 className={styles.bentoTitle}>
                        Đặc điểm & Giá trị dinh dưỡng
                      </h3>
                      <p className={styles.bentoSub}>
                        Thông tin chọn lọc cho {resolvedName}
                      </p>
                    </div>
                  </div>
                </div>

                {hasLongDescription ? (
                  <p className={styles.bentoParagraph}>{productDescription}</p>
                ) : !resolvedNutrition && productDescription ? (
                  <p className={styles.bentoParagraph}>{productDescription}</p>
                ) : null}

                {resolvedNutrition ? (
                  <div className={styles.nutritionBox}>
                    <span className={styles.nutritionLabel}>
                      <Sprout size={14} aria-hidden="true" />
                      <span>Thành phần dinh dưỡng</span>
                    </span>
                    {nutritionChips ? (
                      <div className={styles.nutritionChipGrid}>
                        {nutritionChips.map((chip) => (
                          <span key={chip} className={styles.nutritionChip}>
                            {chip}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className={styles.bentoParagraph}>
                        {resolvedNutrition}
                      </p>
                    )}
                  </div>
                ) : !productDescription ? (
                  <p className={styles.detailText}>
                    Thông tin chi tiết và dinh dưỡng đang được cửa hàng cập
                    nhật.
                  </p>
                ) : null}

                {resolvedName ? (
                  <Link
                    href={`/ai/recipes?ingredient=${encodeURIComponent(resolvedName)}`}
                    className={styles.aiRecipeStrip}
                  >
                    <span className={styles.aiRecipeCopy}>
                      <Sparkles size={18} aria-hidden="true" />
                      <span className={styles.aiRecipeTextWrap}>
                        <span className={styles.aiRecipeTitle}>
                          Gợi ý thực đơn & cách kết hợp với {resolvedName}
                        </span>
                        <span className={styles.aiRecipeSub}>
                          Tự động điền nguyên liệu trong Trợ lý thực đơn AI
                        </span>
                      </span>
                    </span>
                    <span className={styles.aiRecipeCta}>
                      <span>Khám phá</span>
                      <ChevronRight size={15} aria-hidden="true" />
                    </span>
                  </Link>
                ) : null}
              </article>

              {hasOriginSection ? (
                <article className={styles.bentoCard}>
                  <div className={styles.bentoHeader}>
                    <div className={styles.bentoTitleWrap}>
                      <span className={styles.bentoIcon} aria-hidden="true">
                        <Award size={19} />
                      </span>
                      <div>
                        <h3 className={styles.bentoTitle}>
                          Hành trình từ Nông trại đến Cửa hàng
                        </h3>
                        <p className={styles.bentoSub}>
                          Dữ liệu lô hàng thực tế đang mở bán
                        </p>
                      </div>
                    </div>
                  </div>

                  <ol className={styles.timeline}>
                    <li className={styles.timelineStep}>
                      <div className={styles.timelineRail} aria-hidden="true">
                        <span className={styles.timelineDot}>
                          <MapPin size={13} />
                        </span>
                        <span className={styles.timelineLine} />
                      </div>
                      <div className={styles.timelineBody}>
                        <span className={styles.timelineStepTitle}>
                          Nông trại & Xuất xứ
                        </span>
                        <span className={styles.timelineStepValue}>
                          {batchOrigin?.supplier_name ??
                            product.supplier.certification?.trim() ??
                            "Đối tác cung ứng GreenPlus"}
                        </span>
                        {batchOrigin?.production_location ? (
                          <span className={styles.timelineStepSub}>
                            {batchOrigin.production_location}
                          </span>
                        ) : null}
                        {product.supplier.certification?.trim() &&
                        batchOrigin?.supplier_name ? (
                          <span className={styles.timelineStepSub}>
                            Tiêu chuẩn: {product.supplier.certification.trim()}
                          </span>
                        ) : null}
                      </div>
                    </li>

                    {batchOrigin?.harvest_date ? (
                      <li className={styles.timelineStep}>
                        <div className={styles.timelineRail} aria-hidden="true">
                          <span className={styles.timelineDot}>
                            <Sprout size={13} />
                          </span>
                          <span className={styles.timelineLine} />
                        </div>
                        <div className={styles.timelineBody}>
                          <span className={styles.timelineStepTitle}>
                            Ngày thu hoạch lô hiện tại
                          </span>
                          <span className={styles.timelineStepValue}>
                            {formatExpiryShort(batchOrigin.harvest_date)}
                          </span>
                        </div>
                      </li>
                    ) : null}

                    {sellableBatches.length > 0 ? (
                      <li className={styles.timelineStep}>
                        <div className={styles.timelineRail} aria-hidden="true">
                          <span className={styles.timelineDot}>
                            <PackageCheck size={13} />
                          </span>
                        </div>
                        <div className={styles.timelineBody}>
                          <span className={styles.timelineStepTitle}>
                            Lô đang mở bán ({sellableBatches.length})
                          </span>
                          <div className={styles.batchTable}>
                            {sellableBatches.map((batch, idx) => {
                              const daysLeft = formatDaysRemaining(
                                batch.expireDate,
                              );
                              return (
                                <div
                                  key={batch.batchId}
                                  className={styles.batchTile}
                                >
                                  <div className={styles.batchTileTop}>
                                    <span className={styles.batchTileLabel}>
                                      Lô #{idx + 1}
                                    </span>
                                    {daysLeft ? (
                                      <span className={styles.freshnessTag}>
                                        {daysLeft}
                                      </span>
                                    ) : null}
                                  </div>
                                  <span className={styles.batchTileValue}>
                                    HSD: {formatExpiryShort(batch.expireDate)}
                                  </span>
                                  <span className={styles.batchTileLabel}>
                                    Còn {batch.available}{" "}
                                    {cleanUnit ?? "sản phẩm"}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </li>
                    ) : null}
                  </ol>

                  <Link
                    href="/profile/scan-batch"
                    className={styles.traceFooterLink}
                  >
                    <QrCode size={15} aria-hidden="true" />
                    <span>Quét mã QR truy xuất nguồn gốc</span>
                    <ChevronRight size={14} aria-hidden="true" />
                  </Link>
                </article>
              ) : null}
            </section>
          ) : null}

          <section id="product-reviews">
            <div className={styles.sectionHeader}>
              <h3 className={styles.sectionTitle}>Đánh giá từ khách hàng</h3>
            </div>

            {reviews.length >= 3 && averageRating !== null ? (
              <>
                <div className={styles.ratingAnalyticsCard}>
                  <div className={styles.ratingScoreCol}>
                    <span className={styles.ratingBigScore}>{ratingText}</span>
                    <div>
                      <div className={styles.ratingStarsRow} aria-hidden="true">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            size={16}
                            className={
                              i < Math.round(averageRating)
                                ? styles.starGold
                                : undefined
                            }
                          />
                        ))}
                      </div>
                      <p className={styles.reviewDate}>
                        {reviews.length} đánh giá thực tế
                      </p>
                    </div>
                  </div>

                  <div className={styles.ratingBars}>
                    {[5, 4, 3, 2, 1].map((star) => {
                      const count = starCounts[star] ?? 0;
                      const pct =
                        reviews.length > 0
                          ? Math.round((count / reviews.length) * 100)
                          : 0;
                      return (
                        <div key={star} className={styles.ratingBarRow}>
                          <span>{star} ★</span>
                          <div className={styles.ratingBarTrack}>
                            <div
                              className={styles.ratingBarFill}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span>{count}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div
                  className={styles.reviewFilterRow}
                  role="group"
                  aria-label="Lọc đánh giá theo số sao"
                >
                  <button
                    type="button"
                    className={`${styles.reviewFilterChip}${selectedStarFilter === null ? ` ${styles.reviewFilterChipActive}` : ""}`}
                    onClick={() => setSelectedStarFilter(null)}
                  >
                    Tất cả ({reviews.length})
                  </button>
                  {[5, 4, 3, 2, 1]
                    .filter((star) => (starCounts[star] ?? 0) > 0)
                    .map((star) => (
                      <button
                        key={star}
                        type="button"
                        className={`${styles.reviewFilterChip}${selectedStarFilter === star ? ` ${styles.reviewFilterChipActive}` : ""}`}
                        onClick={() => setSelectedStarFilter(star)}
                      >
                        {star} sao ({starCounts[star]})
                      </button>
                    ))}
                </div>
              </>
            ) : reviews.length > 0 && averageRating !== null ? (
              <div className={styles.ratingSummaryCard}>
                <span className={styles.ratingBigScore}>{ratingText}</span>
                <div>
                  <div className={styles.ratingStarsRow} aria-hidden="true">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        size={16}
                        className={
                          i < Math.round(averageRating)
                            ? styles.starGold
                            : undefined
                        }
                      />
                    ))}
                  </div>
                  <p className={styles.reviewDate}>
                    Dựa trên {reviews.length} đánh giá thực tế
                  </p>
                </div>
              </div>
            ) : null}

            {reviews.length === 0 && !loading ? (
              <div className={styles.reviewEmptyCard}>
                <span className={styles.reviewEmptyIcon} aria-hidden="true">
                  <Star size={20} />
                </span>
                <p className={styles.reviewEmptyTitle}>
                  Chưa có đánh giá cho sản phẩm này
                </p>
                <p className={styles.reviewEmptySub}>
                  Hãy đặt mua và chia sẻ cảm nhận về độ tươi ngon để giúp khách
                  hàng khác chọn lựa dễ dàng hơn nhé.
                </p>
              </div>
            ) : (
              <div className={styles.reviewList}>
                {filteredReviews.map((review) => (
                  <article key={review.reviewId} className={styles.reviewCard}>
                    <div className={styles.reviewTop}>
                      <div className={styles.reviewerBlock}>
                        {review.userImageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={review.userImageUrl}
                            alt={review.userName}
                            className={styles.avatar}
                          />
                        ) : (
                          <div className={styles.reviewAvatarFallback}>
                            {review.userName.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <p className={styles.reviewerName}>
                            {review.userName}
                          </p>
                          <p className={styles.reviewDate}>
                            {new Date(review.createdAt).toLocaleDateString(
                              "vi-VN",
                            )}
                          </p>
                        </div>
                      </div>
                      <div className={styles.reviewStars}>
                        {buildStars(
                          Math.max(0, Math.min(5, Math.round(review.rating))),
                        )}
                      </div>
                    </div>
                    <p className={styles.reviewComment}>
                      {review.comment ?? "Không có nội dung đánh giá."}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section>
            <div className={styles.sectionHeader}>
              <h3 className={styles.sectionTitle}>Sản phẩm tương tự</h3>
            </div>
            {!loading && relatedProducts.length === 0 ? (
              <div className={styles.emptyCard}>Chưa có sản phẩm tương tự.</div>
            ) : (
              <div className={styles.similarList}>
                {relatedProducts.slice(0, 4).map((item) => {
                  const snippet = splitPhotoCredits(item.description).body;
                  const unit = item.unit?.trim() || null;
                  return (
                    <Link
                      key={item.productId}
                      href={`/product-detail/${item.productId}`}
                      className={styles.similarLink}
                    >
                      <article className={styles.similarCard}>
                        <div className={styles.similarImage}>
                          <StorefrontArt
                            name={item.name}
                            imageUrl={item.imageUrl}
                          />
                          <span className={styles.similarCategoryBadge}>
                            {item.categoryName ?? "Nông sản"}
                          </span>
                        </div>
                        <div className={styles.similarCopy}>
                          <div className={styles.similarTitleRow}>
                            <p className={styles.similarName}>{item.name}</p>
                            {unit ? (
                              <span className={styles.similarUnitBadge}>
                                {unit}
                              </span>
                            ) : null}
                          </div>
                          {snippet ? (
                            <p className={styles.similarSnippet}>{snippet}</p>
                          ) : null}
                          <div className={styles.similarFooter}>
                            <div className={styles.similarPriceRow}>
                              <p className={styles.similarPrice}>
                                {formatPrice(item.price)}
                              </p>
                              {unit && item.price !== null ? (
                                <span className={styles.similarUnitText}>
                                  / {unit}
                                </span>
                              ) : null}
                            </div>
                            <span className={styles.similarCtaPill}>
                              <span>Xem sản phẩm</span>
                              <ChevronRight size={14} aria-hidden="true" />
                            </span>
                          </div>
                        </div>
                      </article>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </main>

        {lightboxOpen && heroImage ? (
          <div
            className={styles.lightboxOverlay}
            role="dialog"
            aria-modal="true"
            aria-label="Xem ảnh sản phẩm phóng to"
            onClick={() => setLightboxOpen(false)}
          >
            <button
              type="button"
              className={styles.lightboxClose}
              onClick={() => setLightboxOpen(false)}
              aria-label="Đóng ảnh phóng to"
            >
              <X size={22} />
            </button>

            <div
              className={styles.lightboxStage}
              onClick={(event) => event.stopPropagation()}
            >
              {productImages.length > 1 ? (
                <button
                  type="button"
                  className={`${styles.lightboxNavBtn} ${styles.lightboxPrev}`}
                  onClick={() =>
                    setActiveImageIndex(
                      (idx) =>
                        (idx - 1 + productImages.length) % productImages.length,
                    )
                  }
                  aria-label="Ảnh trước"
                >
                  <ChevronLeft size={22} />
                </button>
              ) : null}

              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={heroImage}
                alt={resolvedName ?? "Ảnh sản phẩm"}
                className={styles.lightboxImage}
              />

              {productImages.length > 1 ? (
                <button
                  type="button"
                  className={`${styles.lightboxNavBtn} ${styles.lightboxNext}`}
                  onClick={() =>
                    setActiveImageIndex((idx) => (idx + 1) % productImages.length)
                  }
                  aria-label="Ảnh tiếp theo"
                >
                  <ChevronRight size={22} />
                </button>
              ) : null}
            </div>

            <p className={styles.lightboxCaption}>
              {resolvedName}
              {productImages.length > 1
                ? ` (${safeImageIndex + 1}/${productImages.length})`
                : ""}
            </p>
          </div>
        ) : null}

        {/* Mobile Quick Purchase Options Bottom Sheet (chỉ hiển thị <= 1023px) */}
        {mobileOptionsSheetOpen && product ? (
          <>
            <div
              className={styles.mobileQuickBackdrop}
              aria-hidden="true"
              onClick={() => setMobileOptionsSheetOpen(false)}
            />
            <section
              className={styles.mobileQuickSheet}
              role="dialog"
              aria-modal="true"
              aria-label="Chọn số lượng và hình thức mua"
            >
              <div className={styles.mobileQuickHandleWrap} aria-hidden="true">
                <span className={styles.mobileQuickHandle} />
              </div>
              <div className={styles.mobileQuickHeader}>
                <div className={styles.mobileQuickProduct}>
                  <div className={styles.mobileQuickThumb}>
                    <StorefrontArt
                      name={resolvedName ?? product.name}
                      imageUrl={heroImage}
                    />
                  </div>
                  <div className={styles.mobileQuickMeta}>
                    <strong className={styles.mobileQuickName}>
                      {resolvedName}
                    </strong>
                    <span className={styles.mobileQuickPrice}>
                      {effectiveUnitPrice !== null
                        ? `${formatPrice(effectiveUnitPrice)}${cleanUnit ? ` / ${cleanUnit}` : ""}`
                        : resolvedPrice ?? "Liên hệ"}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.mobileQuickClose}
                  aria-label="Đóng tùy chọn mua hàng"
                  onClick={() => setMobileOptionsSheetOpen(false)}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              <div className={styles.mobileQuickBody}>
                <div className={styles.quantityRow}>
                  <p className={styles.quantityLabel}>Số lượng</p>
                  <div className={styles.quantityControl}>
                    <button
                      type="button"
                      className={styles.quantityButton}
                      onClick={() =>
                        setQuantity((value) => Math.max(1, value - 1))
                      }
                      disabled={quantity <= 1}
                      aria-label="Giảm số lượng"
                    >
                      −
                    </button>
                    <div className={styles.quantityValue}>{quantity}</div>
                    <button
                      type="button"
                      className={styles.quantityButton}
                      onClick={() =>
                        setQuantity((value) =>
                          Math.min(
                            value + 1,
                            Math.max(1, product.inventory.totalAvailable ?? 1),
                          ),
                        )
                      }
                      disabled={quantity >= product.inventory.totalAvailable}
                      aria-label="Tăng số lượng"
                    >
                      +
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  className={styles.mobileQuickSubBtn}
                  disabled={actionBusy || !effectiveAvailability.canPurchase}
                  onClick={() => {
                    if (!isAuthenticated || !routerUser?.user_id) {
                      showAuthRequiredToast(
                        "Vui lòng đăng nhập để đặt lịch mua định kỳ.",
                      );
                      return;
                    }
                    setMobileOptionsSheetOpen(false);
                    setPurchaseMode("cart");
                    setShowSubscriptionModal(true);
                  }}
                >
                  <span className={styles.mobileQuickSubLeft}>
                    <CalendarCheck2 size={16} aria-hidden="true" />
                    <span>Đặt giao định kỳ sản phẩm này</span>
                  </span>
                  <span className={styles.mobileQuickSubRight}>
                    <span>Chọn lịch</span>
                    <ChevronRight size={15} aria-hidden="true" />
                  </span>
                </button>
              </div>
            </section>
          </>
        ) : null}

        <SubscriptionModal
          isOpen={showSubscriptionModal}
          productId={productId ?? ""}
          productName={product?.name ?? "Sản phẩm"}
          price={
            computeDiscountedPrice(
              product?.availablePrice ?? null,
              activePromotion,
            ) ??
            product?.availablePrice ??
            null
          }
          unit={cleanUnit}
          imageUrl={heroImage}
          quantity={quantity}
          onClose={() => setShowSubscriptionModal(false)}
          onSubmit={handleSubscription}
        />
        <GroupPurchaseModal
          isOpen={showGroupPurchaseModal}
          productId={productId ?? ""}
          productName={product?.name ?? "Sản phẩm"}
          regularPrice={product?.availablePrice ?? null}
          onClose={() => setShowGroupPurchaseModal(false)}
          onSubmit={handleGroupPurchase}
          onCreateGroup={handleCreateGroup}
        />
      </div>
    </div>
  );
}
