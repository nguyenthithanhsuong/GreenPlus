"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BellRing,
  CalendarClock,
  Check,
  ChevronRight,
  History,
  MapPin,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  ShoppingCart,
  Trash2,
  X,
} from "lucide-react";
import { useAuthStore } from "@/lib/stores/authStore";
import { useCartUiStore } from "@/lib/stores/cartUiStore";
import { storeFetch } from "@/lib/stores/store-fetch";
import { useSelectedStoreId } from "@/lib/stores/use-selected-store";
import { commerceHref } from "@/lib/stores/commerce-selection";
import { reminderStore, type ReminderStoreContext } from "@/lib/subscriptions/reminder-store";
import SearchableSelect from "../../addresses/SearchableSelect";
import NavigationBar from "../../dashboard/components/NavigationBar";
import { acquireBodyScrollLock } from "../../shared/body-scroll-lock";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import { StorefrontArt } from "../../shared/components/StorefrontProductCard";
import CommerceStorePicker from "../../stores/CommerceStorePicker";
import styles from "./SubscriptionsManagementPage.module.css";

type SubscriptionItem = ReminderStoreContext & {
  subscriptionId: string;
  userId: string;
  productId: string;
  schedule: string;
  status: string;
  startDate: string;
  nextDeliveryPreview: string;
};

type SubscriptionListResponse = {
  subscriptions: SubscriptionItem[];
};

type ProductOption = {
  productId: string;
  name: string;
  unit?: string | null;
  imageUrl: string | null;
  price: number | null;
  isAvailable: boolean;
  canPurchase?: boolean;
};

type OrderListMini = {
  items?: Array<{
    order_id: string;
    status: string;
  }>;
};

type OrderDetailMini = {
  items?: Array<{
    product_id: string;
  }>;
};

type ProductsResponse = {
  items: ProductOption[];
};

type SubscriptionStatus = "active" | "paused" | "cancelled";
type ScheduleValue = "weekly" | "biweekly" | "monthly";

const SCHEDULE_OPTIONS: Array<{
  value: ScheduleValue;
  label: string;
  description: string;
  daysAhead: number;
}> = [
  {
    value: "weekly",
    label: "Hàng tuần",
    description: "Giao đều đặn mỗi 7 ngày",
    daysAhead: 7,
  },
  {
    value: "biweekly",
    label: "Hai tuần một lần",
    description: "Giao mỗi 14 ngày",
    daysAhead: 14,
  },
  {
    value: "monthly",
    label: "Hàng tháng",
    description: "Giao mỗi 30 ngày",
    daysAhead: 30,
  },
];

function normalizeSchedule(value: string): ScheduleValue {
  if (value === "biweekly") return "biweekly";
  if (value === "monthly") return "monthly";
  return "weekly";
}

function formatScheduleLabel(value: string): string {
  if (value === "weekly") return "Hàng tuần";
  if (value === "biweekly") return "Hai tuần một lần";
  if (value === "monthly") return "Hàng tháng";
  return value;
}

function formatStatusLabel(status: string): string {
  if (status === "active") return "Đang hoạt động";
  if (status === "paused") return "Tạm dừng";
  if (status === "cancelled") return "Đã hủy";
  return status;
}

function formatVnd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "Đang cập nhật";
  return `${new Intl.NumberFormat("vi-VN").format(Math.round(value))}đ`;
}

function formatDateVi(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function getWeekdayLabel(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return "";
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  const labels = [
    "Chủ nhật",
    "Thứ hai",
    "Thứ ba",
    "Thứ tư",
    "Thứ năm",
    "Thứ sáu",
    "Thứ bảy",
  ];
  return labels[date.getUTCDay()] ?? "";
}

function getVietnamTodayKey(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

function diffDaysFromToday(isoDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return null;
  const todayMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(getVietnamTodayKey());
  if (!todayMatch) return null;
  const targetUtc = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  const todayUtc = Date.UTC(
    Number(todayMatch[1]),
    Number(todayMatch[2]) - 1,
    Number(todayMatch[3]),
  );
  return Math.round((targetUtc - todayUtc) / (24 * 60 * 60 * 1000));
}

function formatEstimatedFirstDelivery(daysAhead: number): string {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  return new Intl.DateTimeFormat("vi-VN", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export default function SubscriptionsManagementPage() {
  const router = useRouter();
  const initialized = useAuthStore((state) => state.initialized);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const storeId = useSelectedStoreId();
  const applyCartSnapshot = useCartUiStore((state) => state.applyCartSnapshot);
  const showToast = useCartUiStore((state) => state.showToast);

  const [products, setProducts] = useState<ProductOption[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionItem[]>([]);
  const [purchasedCountMap, setPurchasedCountMap] = useState<
    Record<string, number>
  >({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [productId, setProductId] = useState("");
  const [frequency, setFrequency] = useState<ScheduleValue>("weekly");
  const [submitting, setSubmitting] = useState(false);
  const [mobileCreateOpen, setMobileCreateOpen] = useState(false);

  useEffect(() => {
    if (!mobileCreateOpen) return;
    const release = acquireBodyScrollLock();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileCreateOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      release();
    };
  }, [mobileCreateOpen]);

  const [filterStatus, setFilterStatus] = useState<
    "all" | SubscriptionStatus
  >("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSchedule, setEditSchedule] = useState<ScheduleValue>("weekly");
  const [editStartDate, setEditStartDate] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const userId = user?.user_id ?? "";

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      if (!userId) return;
      try {
        const [productsRes, subsRes] = await Promise.all([
          storeId ? storeFetch("/api/products?limit=50", {
            signal,
            cache: "no-store",
          }, storeId) : Promise.resolve(null),
          fetch(
            `/api/subscriptions?userId=${encodeURIComponent(userId)}`,
            { signal, cache: "no-store" },
          ),
        ]);

        const productsData = (productsRes ? await productsRes.json() : { items: [] }) as
          | ProductsResponse
          | { error?: string };
        const subsData = (await subsRes.json()) as
          | SubscriptionListResponse
          | { error?: string };

        if (!subsRes.ok) {
          throw new Error(
            "error" in subsData
              ? (subsData.error ?? "Không thể tải danh sách đơn định kỳ.")
              : "Không thể tải danh sách đơn định kỳ.",
          );
        }

        if (signal?.aborted) return;

        const nextProducts = productsRes?.ok ? (productsData as ProductsResponse).items ?? [] : [];
        const nextSubs =
          (subsData as SubscriptionListResponse).subscriptions ?? [];
        setProducts(nextProducts);
        setSubscriptions(nextSubs);
        setError(productsRes && !productsRes.ok ? "Chưa tải được danh mục để tạo lịch mới. Bạn vẫn có thể sử dụng các lịch đã lưu." : null);

        // Best-effort load customer's previously purchased products at this store
        // so we can prioritize familiar items for recurring orders.
        try {
          if (!storeId) return;
          const ordersRes = await storeFetch(
            `/api/orders?userId=${encodeURIComponent(userId)}`,
            { signal, cache: "no-store" },
            storeId,
          );
          if (ordersRes.ok && !signal?.aborted) {
            const ordersJson = (await ordersRes.json()) as OrderListMini;
            const recentOrderIds = (ordersJson.items ?? [])
              .filter((o) => o.status !== "cancelled")
              .slice(0, 6)
              .map((o) => o.order_id);

            if (recentOrderIds.length > 0) {
              const details = await Promise.all(
                recentOrderIds.map(async (oid) => {
                  try {
                    const r = await storeFetch(
                      `/api/orders/${encodeURIComponent(oid)}?userId=${encodeURIComponent(userId)}`,
                      { signal, cache: "no-store" },
                      storeId,
                    );
                    if (!r.ok) return null;
                    return (await r.json()) as OrderDetailMini;
                  } catch {
                    return null;
                  }
                }),
              );
              if (!signal?.aborted) {
                const counts: Record<string, number> = {};
                for (const d of details) {
                  for (const it of d?.items ?? []) {
                    if (it.product_id) {
                      counts[it.product_id] = (counts[it.product_id] ?? 0) + 1;
                    }
                  }
                }
                setPurchasedCountMap(counts);
              }
            } else if (!signal?.aborted) {
              setPurchasedCountMap({});
            }
          }
        } catch {
          // Non-fatal: full searchable store catalog remains available.
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!signal?.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Không thể tải dữ liệu đơn định kỳ.",
          );
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [userId, storeId],
  );

  useEffect(() => {
    if (!initialized) return;
    if (!isAuthenticated || !userId) {
      router.replace("/login");
      return;
    }
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        return loadData(controller.signal);
      }
      return undefined;
    });

    return () => controller.abort();
  }, [initialized, isAuthenticated, userId, storeId, router, loadData]);

  const productMap = useMemo(() => {
    const map = new Map<string, ProductOption>();
    subscriptions.forEach(item => {
      if (item.productName) map.set(item.productId, {
        productId: item.productId, name: item.productName, unit: item.productUnit,
        imageUrl: item.productImageUrl ?? null, price: null, isAvailable: Boolean(item.canShop),
      });
    });
    products.forEach((p) => map.set(p.productId, p));
    return map;
  }, [products, subscriptions]);

  const activeSubProductIds = useMemo(
    () =>
      new Set(
        subscriptions
          .filter((s) => s.status === "active")
          .map((s) => s.productId),
      ),
    [subscriptions],
  );

  // Exclude out-of-stock products and products that already have an active subscription
  const eligibleProducts = useMemo(() => {
    return products
      .filter(
        (p) =>
          p.isAvailable &&
          p.canPurchase !== false &&
          !activeSubProductIds.has(p.productId),
      )
      .sort((a, b) => {
        const aBought = purchasedCountMap[a.productId] ?? 0;
        const bBought = purchasedCountMap[b.productId] ?? 0;
        if (aBought !== bBought) return bBought - aBought;
        return a.name.localeCompare(b.name, "vi");
      });
  }, [products, activeSubProductIds, purchasedCountMap]);

  const purchasedQuickPicks = useMemo(
    () =>
      eligibleProducts
        .filter((p) => (purchasedCountMap[p.productId] ?? 0) > 0)
        .slice(0, 6),
    [eligibleProducts, purchasedCountMap],
  );

  const searchableProductOptions = useMemo(
    () =>
      eligibleProducts.map((p) => {
        const boughtTimes = purchasedCountMap[p.productId] ?? 0;
        const priceSuffix =
          p.price !== null ? ` · ${formatVnd(p.price)}` : "";
        return {
          value: p.productId,
          label:
            boughtTimes > 0
              ? `${p.name} (Đã mua)${priceSuffix}`
              : `${p.name}${priceSuffix}`,
        };
      }),
    [eligibleProducts, purchasedCountMap],
  );

  const effectiveProductId = useMemo(() => {
    if (
      productId &&
      eligibleProducts.some((p) => p.productId === productId)
    ) {
      return productId;
    }
    return purchasedQuickPicks[0]?.productId ?? "";
  }, [productId, eligibleProducts, purchasedQuickPicks]);

  const selectedProduct = useMemo(
    () => productMap.get(effectiveProductId) ?? null,
    [productMap, effectiveProductId],
  );

  const selectedScheduleMeta = useMemo(
    () =>
      SCHEDULE_OPTIONS.find((opt) => opt.value === frequency) ??
      SCHEDULE_OPTIONS[0],
    [frequency],
  );

  const counts = useMemo(() => {
    let active = 0;
    let paused = 0;
    let cancelled = 0;
    for (const s of subscriptions) {
      if (s.status === "active") active += 1;
      else if (s.status === "paused") paused += 1;
      else if (s.status === "cancelled") cancelled += 1;
    }
    return { all: subscriptions.length, active, paused, cancelled };
  }, [subscriptions]);

  const filteredSubscriptions = useMemo(() => {
    const list =
      filterStatus === "all"
        ? subscriptions
        : subscriptions.filter((s) => s.status === filterStatus);

    return [...list].sort((a, b) => {
      const order: Record<string, number> = {
        active: 0,
        paused: 1,
        cancelled: 2,
      };
      const statusDiff = (order[a.status] ?? 9) - (order[b.status] ?? 9);
      if (statusDiff !== 0) return statusDiff;
      return a.nextDeliveryPreview.localeCompare(b.nextDeliveryPreview);
    });
  }, [subscriptions, filterStatus]);

  const handleCreate = async () => {
    if (!user?.user_id || !effectiveProductId || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.user_id,
          productId: effectiveProductId,
          frequency,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        const rawErr = data.error ?? "";
        const friendlyErr = /duplicate active subscription/i.test(rawErr)
          ? "Sản phẩm này đã có lịch đặt định kỳ đang hoạt động."
          : rawErr || "Không thể tạo đơn định kỳ.";
        throw new Error(friendlyErr);
      }
      showToast({
        tone: "success",
        title: "Đã tạo lịch định kỳ mới",
        description: `${selectedProduct?.name ?? "Sản phẩm"} · ${formatScheduleLabel(frequency)}`,
        imageUrl: selectedProduct?.imageUrl ?? null,
      });
      setProductId("");
      setFilterStatus("active");
      setMobileCreateOpen(false);
      await loadData();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Không thể tạo đơn định kỳ.";
      setError(msg);
      showToast({ tone: "error", title: "Chưa tạo được lịch", description: msg });
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePause = async (item: SubscriptionItem) => {
    if (!user?.user_id || busyId) return;
    const nextStatus: SubscriptionStatus =
      item.status === "paused" ? "active" : "paused";
    setBusyId(item.subscriptionId);
    try {
      const res = await fetch("/api/subscriptions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.user_id,
          subscriptionId: item.subscriptionId,
          schedule: normalizeSchedule(item.schedule),
          status: nextStatus,
          startDate: item.startDate,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Không thể cập nhật trạng thái.");
      }
      showToast({
        tone: "success",
        title:
          nextStatus === "paused"
            ? "Đã tạm dừng lịch định kỳ"
            : "Đã kích hoạt lại lịch định kỳ",
        description: productMap.get(item.productId)?.name,
      });
      await loadData();
    } catch (err) {
      showToast({
        tone: "error",
        title: "Không cập nhật được",
        description:
          err instanceof Error ? err.message : "Vui lòng thử lại sau.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleStartEdit = (item: SubscriptionItem) => {
    setEditingId(item.subscriptionId);
    setEditSchedule(normalizeSchedule(item.schedule));
    setEditStartDate(item.startDate);
  };

  const handleSaveEdit = async (item: SubscriptionItem) => {
    if (!user?.user_id || busyId) return;
    setBusyId(item.subscriptionId);
    try {
      const res = await fetch("/api/subscriptions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.user_id,
          subscriptionId: item.subscriptionId,
          schedule: editSchedule,
          status:
            item.status === "paused"
              ? "paused"
              : item.status === "cancelled"
                ? "cancelled"
                : "active",
          startDate: editStartDate,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Không thể lưu thay đổi.");
      }
      setEditingId(null);
      showToast({
        tone: "success",
        title: "Đã cập nhật lịch định kỳ",
        description: `${formatScheduleLabel(editSchedule)} · Bắt đầu ${formatDateVi(editStartDate)}`,
      });
      await loadData();
    } catch (err) {
      showToast({
        tone: "error",
        title: "Chưa lưu được thay đổi",
        description:
          err instanceof Error ? err.message : "Vui lòng thử lại sau.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleOrderNowToCart = async (item: SubscriptionItem) => {
    if (!user?.user_id || busyId) return;
    setBusyId(item.subscriptionId);
    try {
      const targetStore = reminderStore(item);
      if (!targetStore) throw new Error("Sản phẩm hoặc cửa hàng của lịch nhắc hiện không còn khả dụng. Vui lòng xem lại lịch.");
      const res = await storeFetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.user_id,
          productId: item.productId,
          quantity: 1,
        }),
      }, targetStore);
      const data = (await res.json()) as {
        error?: string;
        items?: Array<{ quantity?: number }>;
      };
      if (!res.ok) {
        throw new Error(
          data.error || "Sản phẩm này hiện tạm hết hàng tại cửa hàng.",
        );
      }
      applyCartSnapshot(data, true);
      showToast({
        tone: "success",
        title: "Đã thêm vào giỏ hàng",
        description:
          productMap.get(item.productId)?.name ?? "Sản phẩm định kỳ",
        actionLabel: "Xem giỏ hàng",
        actionHref: commerceHref("/cart", targetStore, "cart"),
      });
      router.push(commerceHref("/cart", targetStore, "cart"));
    } catch (err) {
      showToast({
        tone: "error",
        title: "Không thêm được vào giỏ",
        description:
          err instanceof Error ? err.message : "Vui lòng thử lại sau.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: SubscriptionItem) => {
    if (!user?.user_id || busyId) return;
    const name = productMap.get(item.productId)?.name ?? "sản phẩm này";
    if (!window.confirm(`Hủy lịch giao định kỳ cho "${name}"?`)) return;

    setBusyId(item.subscriptionId);
    try {
      const res = await fetch("/api/subscriptions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.user_id,
          subscriptionId: item.subscriptionId,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Không thể hủy đơn định kỳ.");
      }
      if (editingId === item.subscriptionId) setEditingId(null);
      showToast({
        tone: "info",
        title: "Đã hủy lịch định kỳ",
        description: name,
      });
      await loadData();
    } catch (err) {
      showToast({
        tone: "error",
        title: "Không thể hủy lịch",
        description:
          err instanceof Error ? err.message : "Vui lòng thử lại sau.",
      });
    } finally {
      setBusyId(null);
    }
  };

  if (!initialized) {
    return (
      <div className={styles.page}>
        <div className={styles.container}>
          <main className={styles.main}>
            <div className={styles.emptyCard} role="status">
              <p className={styles.emptyDesc}>Đang kiểm tra phiên đăng nhập...</p>
            </div>
          </main>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return null;
  }

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <StorefrontPageHeader
          title="Đơn đặt định kỳ"
          description="Nhắc lịch giao nông sản đều đặn theo tuần hoặc tháng — tạm dừng hay đổi lịch chỉ bằng 1 chạm."
          backHref="/orders"
          backLabel="Quay lại Đơn hàng"
          action={
            <button
              type="button"
              className={styles.mobileCreateTrigger}
              onClick={() => setMobileCreateOpen(true)}
            >
              <Plus size={15} aria-hidden="true" />
              <span>Tạo lịch mới</span>
            </button>
          }
        />

        <CommerceStorePicker />

        <main className={styles.main}>
          {error ? (
            <p className={styles.errorBanner} role="alert">
              {error}
            </p>
          ) : null}

          <div className={styles.layout}>
            {mobileCreateOpen ? (
              <div
                className={styles.mobileCreateBackdrop}
                aria-hidden="true"
                onClick={() => setMobileCreateOpen(false)}
              />
            ) : null}

            {/* Cột trái trên Desktop / Bottom Sheet tạo mới trên Mobile */}
            <section
              className={`${styles.panelCard} ${styles.createSticky}${mobileCreateOpen ? ` ${styles.createStickyOpen}` : ""}`}
              aria-label="Tạo đơn định kỳ mới"
            >
              <div className={styles.mobileSheetHandleWrap} aria-hidden="true">
                <span className={styles.mobileSheetHandle} />
              </div>
              <div className={styles.panelHeading}>
                <div>
                  <h2 className={styles.panelTitle}>
                    <Plus size={17} aria-hidden="true" />
                    <span>Tạo lịch định kỳ mới</span>
                  </h2>
                  <p className={styles.panelSub}>
                    Chọn món dùng thường xuyên để hệ thống tự động nhắc lịch giao.
                  </p>
                </div>
                <button
                  type="button"
                  className={styles.mobileCreateClose}
                  aria-label="Đóng biểu mẫu tạo lịch"
                  onClick={() => setMobileCreateOpen(false)}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              {purchasedQuickPicks.length > 0 ? (
                <div className={styles.field}>
                  <span className={styles.quickPickHeading}>
                    <History size={14} aria-hidden="true" />
                    <span>Món bạn từng mua tại cửa hàng này</span>
                  </span>
                  <div className={styles.quickPickRow}>
                    {purchasedQuickPicks.map((item) => {
                      const active = effectiveProductId === item.productId;
                      return (
                        <button
                          key={item.productId}
                          type="button"
                          className={`${styles.quickPickChip} ${
                            active ? styles.quickPickChipActive : ""
                          }`}
                          onClick={() => setProductId(item.productId)}
                        >
                          <span className={styles.quickPickName}>
                            {item.name}
                          </span>
                          {active ? (
                            <Check size={13} strokeWidth={2.6} aria-hidden="true" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {eligibleProducts.length > 0 ? (
                <SearchableSelect
                  label={
                    purchasedQuickPicks.length > 0
                      ? "Hoặc tìm sản phẩm khác tại cửa hàng"
                      : "Tìm & chọn sản phẩm tại cửa hàng"
                  }
                  placeholder="Gõ tên sản phẩm (có dấu hoặc không dấu)..."
                  options={searchableProductOptions}
                  value={effectiveProductId}
                  disabled={submitting || loading}
                  emptyText="Không tìm thấy sản phẩm phù hợp (các món đã có lịch hoạt động hoặc hết hàng đã được ẩn)."
                  onChange={(nextId) => setProductId(nextId)}
                />
              ) : !loading ? (
                <p className={styles.allSubscribedNote}>
                  Tất cả sản phẩm đang mở bán tại cửa hàng này đều đã có lịch
                  đặt định kỳ hoạt động.
                </p>
              ) : null}

              {selectedProduct ? (
                <div className={styles.productPreview}>
                  <div className={styles.previewThumb}>
                    {selectedProduct.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={selectedProduct.imageUrl}
                        alt={selectedProduct.name}
                      />
                    ) : (
                      <StorefrontArt name={selectedProduct.name} />
                    )}
                  </div>
                  <div className={styles.previewCopy}>
                    <p className={styles.previewName}>{selectedProduct.name}</p>
                    <p className={styles.previewPrice}>
                      {formatVnd(selectedProduct.price)}
                      {selectedProduct.unit ? (
                        <span className={styles.previewUnit}>
                          {" "}
                          / {selectedProduct.unit}
                        </span>
                      ) : null}
                    </p>
                  </div>
                </div>
              ) : null}

              <div className={styles.field}>
                <span className={styles.label}>Tần suất giao hàng</span>
                <div
                  className={styles.scheduleGrid}
                  role="radiogroup"
                  aria-label="Chọn tần suất"
                >
                  {SCHEDULE_OPTIONS.map((opt) => {
                    const active = frequency === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`${styles.scheduleCard} ${
                          active ? styles.scheduleCardActive : ""
                        }`}
                        onClick={() => setFrequency(opt.value)}
                      >
                        <span
                          className={`${styles.scheduleRadio} ${
                            active ? styles.scheduleRadioActive : ""
                          }`}
                          aria-hidden="true"
                        >
                          {active ? <Check size={11} strokeWidth={2.8} /> : null}
                        </span>
                        <span className={styles.scheduleCopy}>
                          <span className={styles.scheduleTitle}>
                            {opt.label}
                          </span>
                          <span className={styles.scheduleDesc}>
                            {opt.description}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={styles.nextEstimateBox}>
                <CalendarClock size={16} aria-hidden="true" />
                <span>
                  Đợt giao đầu tiên dự kiến:{" "}
                  <strong>
                    {formatEstimatedFirstDelivery(selectedScheduleMeta.daysAhead)}
                  </strong>
                </span>
              </div>

              <button
                type="button"
                className={styles.primaryBtn}
                disabled={submitting || !effectiveProductId}
                onClick={() => void handleCreate()}
              >
                <Plus size={16} aria-hidden="true" />
                <span>{submitting ? "Đang tạo lịch..." : "Tạo lịch định kỳ"}</span>
              </button>
            </section>

            {/* Cột phải: Danh sách lịch định kỳ của khách */}
            <section
              className={styles.panelCard}
              aria-label="Danh sách lịch định kỳ"
            >
              <div
                className={`${styles.panelHeading} ${styles.listPanelHeading}`}
              >
                <div>
                  <h2 className={styles.panelTitle}>
                    <CalendarClock size={17} aria-hidden="true" />
                    <span>Lịch định kỳ của bạn ({counts.all})</span>
                  </h2>
                  <p className={styles.panelSub}>
                    {counts.active > 0
                      ? `Đang có ${counts.active} lịch hoạt động — hệ thống sẽ nhắc bạn sớm trên trang Đơn hàng.`
                      : "Tạo lịch định kỳ bên cạnh hoặc bật lịch giao định kỳ trực tiếp trên trang Chi tiết sản phẩm."}
                  </p>
                </div>
              </div>

              <div className={styles.filterRow} role="tablist">
                {(
                  [
                    {
                      value: "all",
                      label: "Tất cả",
                      mobileLabel: "Tất cả",
                      count: counts.all,
                    },
                    {
                      value: "active",
                      label: "Đang hoạt động",
                      mobileLabel: "Hoạt động",
                      count: counts.active,
                    },
                    {
                      value: "paused",
                      label: "Tạm dừng",
                      mobileLabel: "Tạm dừng",
                      count: counts.paused,
                    },
                    {
                      value: "cancelled",
                      label: "Đã hủy",
                      mobileLabel: "Đã hủy",
                      count: counts.cancelled,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.value}
                    type="button"
                    role="tab"
                    aria-selected={filterStatus === tab.value}
                    className={`${styles.filterPill} ${
                      filterStatus === tab.value ? styles.filterPillActive : ""
                    }`}
                    onClick={() => setFilterStatus(tab.value)}
                  >
                    <span className={styles.filterTabDesktop}>
                      {tab.label} ({tab.count})
                    </span>
                    <span className={styles.filterTabMobile}>
                      <span>{tab.mobileLabel}</span>
                      {tab.count > 0 ? (
                        <span className={styles.filterTabCount}>
                          {tab.count}
                        </span>
                      ) : null}
                    </span>
                  </button>
                ))}
              </div>

              {loading ? (
                <div className={styles.emptyCard} role="status">
                  <p className={styles.emptyDesc}>
                    Đang tải danh sách đơn định kỳ...
                  </p>
                </div>
              ) : filteredSubscriptions.length === 0 ? (
                <div className={styles.emptyCard}>
                  <span className={styles.emptyIcon} aria-hidden="true">
                    <CalendarClock size={22} />
                  </span>
                  <p className={styles.emptyTitle}>
                    {filterStatus === "all"
                      ? "Chưa có lịch đặt định kỳ nào"
                      : "Không có lịch định kỳ ở trạng thái này"}
                  </p>
                  <p className={styles.emptyDesc}>
                    Đặt lịch giao hàng tuần cho các món hay dùng như rau sạch,
                    trái cây hay trứng để tiết kiệm thời gian chọn lại mỗi lần.
                  </p>
                </div>
              ) : (
                <div className={styles.listGrid}>
                  {filteredSubscriptions.map((item) => {
                    const product = productMap.get(item.productId);
                    const isEditing = editingId === item.subscriptionId;
                    const isBusy = busyId === item.subscriptionId;
                    const daysLeft =
                      item.status === "active"
                        ? diffDaysFromToday(item.nextDeliveryPreview)
                        : null;
                    const isDueToday = daysLeft !== null && daysLeft <= 0;
                    const isSoon = daysLeft !== null && daysLeft > 0 && daysLeft <= 3;
                    const targetStore = reminderStore(item);
                    const productHref = targetStore ? commerceHref(`/product-detail/${item.productId}?backTo=${encodeURIComponent("/subscriptions")}`, targetStore, "cart") : "/subscriptions";

                    return (
                      <article
                        key={item.subscriptionId}
                        className={`${styles.subCard} ${
                          isDueToday
                            ? styles.subCardDue
                            : item.status === "paused"
                              ? styles.subCardPaused
                              : item.status === "cancelled"
                                ? styles.subCardCancelled
                                : ""
                        }`}
                      >
                        <div className={styles.subTop}>
                          <div className={styles.subProduct}>
                            <Link href={productHref} className={styles.subThumb} aria-disabled={!targetStore} onClick={event => { if (!targetStore) event.preventDefault(); }}>
                              {product?.imageUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={product.imageUrl}
                                  alt={product.name}
                                />
                              ) : (
                                <StorefrontArt
                                  name={product?.name ?? "Sản phẩm"}
                                />
                              )}
                            </Link>
                            <div className={styles.subInfo}>
                              <Link
                                href={productHref}
                                className={styles.subName}
                                aria-disabled={!targetStore}
                                onClick={event => { if (!targetStore) event.preventDefault(); }}
                              >
                                {product?.name ??
                                  "Sản phẩm hiện không còn trong danh mục"}
                              </Link>
                              <div className={styles.subMetaRow}>
                                <span className={styles.subStore}><MapPin size={12} aria-hidden="true" />{item.storeName ?? "Chưa xác định cửa hàng"}{!targetStore ? " · Tạm không thể mua" : ""}</span>
                                {product?.price !== null &&
                                product?.price !== undefined ? (
                                  <span className={styles.subPrice}>
                                    {formatVnd(product.price)}
                                    {product.unit ? ` / ${product.unit}` : ""}
                                  </span>
                                ) : null}
                                <Link
                                  href={productHref}
                                  className={styles.viewProductLink}
                                  aria-disabled={!targetStore}
                                  onClick={event => { if (!targetStore) event.preventDefault(); }}
                                >
                                  <span>Xem sản phẩm</span>
                                  <ChevronRight size={13} aria-hidden="true" />
                                </Link>
                              </div>
                            </div>
                          </div>

                          <span
                            className={`${styles.statusBadge} ${
                              item.status === "active"
                                ? styles.statusActive
                                : item.status === "paused"
                                  ? styles.statusPaused
                                  : styles.statusCancelled
                            }`}
                          >
                            {formatStatusLabel(item.status)}
                          </span>
                        </div>

                        {item.status === "active" ? (
                          <div className={styles.countdownStrip}>
                            <span className={styles.countdownLeft}>
                              <BellRing size={15} aria-hidden="true" />
                              <span>
                                Lần nhắc tới:{" "}
                                {formatDateVi(item.nextDeliveryPreview)}
                                {getWeekdayLabel(item.nextDeliveryPreview)
                                  ? ` (${getWeekdayLabel(item.nextDeliveryPreview)})`
                                  : ""}
                              </span>
                            </span>
                            {daysLeft !== null ? (
                              <span
                                className={`${styles.countdownPill} ${
                                  isDueToday
                                    ? styles.countdownDue
                                    : isSoon
                                      ? styles.countdownSoon
                                      : styles.countdownNormal
                                }`}
                              >
                                {isDueToday
                                  ? "Đến hạn hôm nay"
                                  : `Còn ${daysLeft} ngày`}
                              </span>
                            ) : null}
                          </div>
                        ) : null}

                        <div className={styles.detailsRow}>
                          <span>
                            Tần suất:{" "}
                            <strong>{formatScheduleLabel(item.schedule)}</strong>
                          </span>
                          <span>
                            Bắt đầu:{" "}
                            <strong>{formatDateVi(item.startDate)}</strong>
                          </span>
                        </div>

                        {isEditing ? (
                          <div className={styles.editBox}>
                            <div className={styles.editGrid}>
                              <div className={styles.field}>
                                <label className={styles.label}>Tần suất</label>
                                <select
                                  className={styles.select}
                                  value={editSchedule}
                                  disabled={isBusy}
                                  onChange={(e) =>
                                    setEditSchedule(
                                      e.target.value as ScheduleValue,
                                    )
                                  }
                                >
                                  {SCHEDULE_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className={styles.field}>
                                <label className={styles.label}>
                                  Ngày bắt đầu mới
                                </label>
                                <input
                                  type="date"
                                  className={styles.dateInput}
                                  value={editStartDate}
                                  disabled={isBusy}
                                  onChange={(e) =>
                                    setEditStartDate(e.target.value)
                                  }
                                />
                              </div>
                            </div>

                            <div className={styles.actionRow}>
                              <button
                                type="button"
                                className={styles.actionBtnPrimary}
                                disabled={isBusy}
                                onClick={() => void handleSaveEdit(item)}
                              >
                                <Check size={14} aria-hidden="true" />
                                <span>
                                  {isBusy ? "Đang lưu..." : "Lưu lịch mới"}
                                </span>
                              </button>
                              <button
                                type="button"
                                className={styles.actionBtn}
                                disabled={isBusy}
                                onClick={() => setEditingId(null)}
                              >
                                Hủy
                              </button>
                            </div>
                          </div>
                        ) : item.status !== "cancelled" ? (
                          <div className={styles.actionRow}>
                            {item.status === "active" &&
                            (isDueToday || isSoon) ? (
                              <button
                                type="button"
                                className={styles.actionBtnPrimary}
                                disabled={isBusy || !targetStore}
                                onClick={() => void handleOrderNowToCart(item)}
                              >
                                <ShoppingCart size={14} aria-hidden="true" />
                                <span>
                                  {isDueToday
                                    ? "Đặt giao hôm nay"
                                    : "Thêm vào giỏ ngay"}
                                </span>
                              </button>
                            ) : null}

                            <button
                              type="button"
                              className={styles.actionBtn}
                              disabled={isBusy}
                              onClick={() => void handleTogglePause(item)}
                            >
                              {item.status === "paused" ? (
                                <>
                                  <PlayCircle size={14} aria-hidden="true" />
                                  <span>Tiếp tục lịch</span>
                                </>
                              ) : (
                                <>
                                  <PauseCircle size={14} aria-hidden="true" />
                                  <span>Tạm dừng</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              className={styles.actionBtn}
                              disabled={isBusy}
                              onClick={() => handleStartEdit(item)}
                            >
                              <Pencil size={14} aria-hidden="true" />
                              <span>Đổi lịch</span>
                            </button>

                            <button
                              type="button"
                              className={styles.actionBtnDanger}
                              disabled={isBusy}
                              onClick={() => void handleDelete(item)}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                              <span>Hủy lịch</span>
                            </button>
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </main>

        <NavigationBar />
      </div>
    </div>
  );
}
