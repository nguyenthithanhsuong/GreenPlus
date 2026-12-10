"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  MapPin,
  Package,
  RotateCcw,
  Truck,
  XCircle,
} from "lucide-react";
import { useAuthStore } from "@/lib/stores/authStore";
import { useCartUiStore } from "@/lib/stores/cartUiStore";
import { useCurrentStore } from "../../stores/useCurrentStore";
import { commerceHref } from "@/lib/stores/commerce-selection";
import { storeFetch as fetchAtStore } from "@/lib/stores/store-fetch";
import { singleReminderStore, type ReminderStoreContext } from "@/lib/subscriptions/reminder-store";
import ConfirmationDialog from "../../shared/components/ConfirmationDialog";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import CommerceStorePicker from "../../stores/CommerceStorePicker";
import styles from "./Orders.module.css";

type OrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "delivering"
  | "completed"
  | "cancelled";

type OrderPreviewItem = {
  product_id: string;
  product_name: string | null;
  image_url: string | null;
  quantity: number;
  price: number;
};

type OrderItem = {
  order_id: string;
  order_date: string;
  status: OrderStatus;
  status_label: string;
  total_amount: number;
  delivery_address: string;
  delivery_fee: number;
  note: string | null;
  created_at: string;
  preview_images: string[];
  preview_items?: OrderPreviewItem[];
  item_count?: number;
};

type OrdersResponse = {
  items: OrderItem[];
};

type SubscriptionSummaryItem = ReminderStoreContext & {
  subscriptionId: string;
  userId: string;
  productId: string;
  schedule: string;
  status: string;
  startDate: string;
  nextDeliveryPreview: string;
};

type SubscriptionListResponse = {
  subscriptions: SubscriptionSummaryItem[];
};

type OrderDetailMini = {
  items: Array<{
    product_id: string;
    quantity: number;
    product_name: string | null;
  }>;
};

type SummaryGroup = "all" | "active" | "completed" | "cancelled";
type ActiveSubFilter = "all_active" | "pending" | "confirmed" | "preparing" | "delivering";

const ACTIVE_STATUSES: OrderStatus[] = [
  "pending",
  "confirmed",
  "preparing",
  "delivering",
];

const ORDER_STATUS_SEQUENCE: OrderStatus[] = [
  "delivering",
  "preparing",
  "confirmed",
  "pending",
  "completed",
  "cancelled",
];

const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: "Chờ xác nhận",
  confirmed: "Đã xác nhận",
  preparing: "Đang chuẩn bị",
  delivering: "Đang giao",
  completed: "Hoàn thành",
  cancelled: "Đã hủy",
};

const STATUS_GROUP_HEADING: Record<OrderStatus, string> = {
  pending: "Đơn chờ xác nhận",
  confirmed: "Đơn đã xác nhận",
  preparing: "Đơn đang chuẩn bị",
  delivering: "Đơn đang giao",
  completed: "Đơn hoàn thành",
  cancelled: "Đơn đã hủy",
};

function toStatus(value: string): OrderStatus {
  if (ORDER_STATUS_SEQUENCE.includes(value as OrderStatus)) {
    return value as OrderStatus;
  }
  return "pending";
}

function getStatusBadgeClass(status: OrderStatus): string {
  if (status === "pending") return styles.statusPending;
  if (status === "completed") return styles.statusCompleted;
  if (status === "cancelled") return styles.statusCancelled;
  return styles.statusActive;
}

function formatPrice(value: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(Math.round(value))}đ`;
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function getVietnamDateKey(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "0000";
  const month = parts.find((p) => p.type === "month")?.value ?? "00";
  const day = parts.find((p) => p.type === "day")?.value ?? "00";
  return `${year}-${month}-${day}`;
}

function formatShortDateVi(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function diffDaysFromTodayVi(isoDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  const todayMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(getVietnamDateKey());
  if (!match || !todayMatch) return null;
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

export default function Orders({ returnHref = "/dashboard" }: { returnHref?: string }) {
  const sessionId = useAuthStore((state) => state.session?.session_id ?? "");
  const { storeId } = useCurrentStore();
  return <OrdersContent key={`${sessionId}:${storeId}`} returnHref={returnHref} />;
}

function OrdersContent({ returnHref }: { returnHref: string }) {
  const router = useRouter();
  const initialized = useAuthStore((state) => state.initialized);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const { storeId, storeFetch, loading: selectionLoading } = useCurrentStore();
  const fromCart = new URL(returnHref, "https://customer.local").pathname === "/cart";
  const applyCartSnapshot = useCartUiStore((state) => state.applyCartSnapshot);
  const showToast = useCartUiStore((state) => state.showToast);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reorderingOrderId, setReorderingOrderId] = useState<string | null>(
    null,
  );
  const [autoOrdering, setAutoOrdering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionSummaryItem[]>(
    [],
  );
  const [summaryGroup, setSummaryGroup] = useState<SummaryGroup>("all");
  const [activeSubFilter, setActiveSubFilter] =
    useState<ActiveSubFilter>("all_active");
  const [cancelTarget, setCancelTarget] = useState<OrderItem | null>(null);

  // Backward compatibility if an old link opens /orders?tab=cart
  useEffect(() => {
    if (typeof window === "undefined") return;
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (tab === "cart") {
      router.replace("/cart");
    }
  }, [router]);

  useEffect(() => {
    if (!initialized) return;
    if (!isAuthenticated || !user?.user_id) {
      router.replace("/login");
      return;
    }
    if (!storeId) return;

    const controller = new AbortController();
    const loadOrders = async () => {
      setLoading(true);
      setError(null);
      try {
        const ordersRes = await storeFetch(
            `/api/orders?userId=${encodeURIComponent(user.user_id)}`,
            { signal: controller.signal, cache: "no-store" },
          );

        if (!ordersRes.ok) {
          throw new Error("Không thể tải danh sách đơn hàng.");
        }

        const ordersData = (await ordersRes.json()) as OrdersResponse;
        if (!controller.signal.aborted) {
          setOrders(
            (ordersData.items ?? []).map((item) => ({
              ...item,
              status: toStatus(item.status),
            })),
          );
        }

      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setOrders([]);
          setError(
            err instanceof Error
              ? err.message
              : "Không thể tải danh sách đơn hàng.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void loadOrders();
    return () => controller.abort();
  }, [initialized, isAuthenticated, user?.user_id, storeId, storeFetch, router]);

  // Reminders belong to the account, including stores with no real order/cart yet.
  useEffect(() => {
    if (!initialized || !isAuthenticated || !user?.user_id) return;
    const controller = new AbortController();
    void fetch(`/api/subscriptions?userId=${encodeURIComponent(user.user_id)}`, {
      signal: controller.signal, cache: "no-store",
    }).then(async response => {
      if (!response.ok) throw new Error("Không tải được lịch nhắc mua.");
      return await response.json() as SubscriptionListResponse;
    }).then(data => {
      if (!controller.signal.aborted) setSubscriptions(data.subscriptions ?? []);
    }).catch(() => {
      if (!controller.signal.aborted) setSubscriptions([]);
    });
    return () => controller.abort();
  }, [initialized, isAuthenticated, user?.user_id]);

  const counts = useMemo(() => {
    const byStatus: Record<OrderStatus, number> = {
      pending: 0,
      confirmed: 0,
      preparing: 0,
      delivering: 0,
      completed: 0,
      cancelled: 0,
    };
    orders.forEach((order) => {
      byStatus[order.status] = (byStatus[order.status] ?? 0) + 1;
    });
    return {
      all: orders.length,
      active:
        byStatus.pending +
        byStatus.confirmed +
        byStatus.preparing +
        byStatus.delivering,
      completed: byStatus.completed,
      cancelled: byStatus.cancelled,
      byStatus,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    if (summaryGroup === "all") return orders;
    if (summaryGroup === "completed") {
      return orders.filter((o) => o.status === "completed");
    }
    if (summaryGroup === "cancelled") {
      return orders.filter((o) => o.status === "cancelled");
    }
    if (activeSubFilter === "all_active") {
      return orders.filter((o) => ACTIVE_STATUSES.includes(o.status));
    }
    return orders.filter((o) => o.status === activeSubFilter);
  }, [orders, summaryGroup, activeSubFilter]);

  const groupedOrders = useMemo(() => {
    const groups: Record<OrderStatus, OrderItem[]> = {
      pending: [],
      confirmed: [],
      preparing: [],
      delivering: [],
      completed: [],
      cancelled: [],
    };
    filteredOrders.forEach((order) => {
      groups[order.status].push(order);
    });
    return groups;
  }, [filteredOrders]);

  const activeSubscriptionsCount = useMemo(
    () => subscriptions.filter((s) => s.status === "active").length,
    [subscriptions],
  );

  const dueSubscriptions = useMemo(
    () =>
      subscriptions.filter((s) => {
        if (s.status !== "active") return false;
        const diff = diffDaysFromTodayVi(s.nextDeliveryPreview);
        return diff !== null && diff <= 0;
      }),
    [subscriptions],
  );

  const upcomingReminder = useMemo(() => {
    const activeUpcoming = subscriptions
      .filter((s) => s.status === "active")
      .map((s) => ({
        sub: s,
        daysLeft: diffDaysFromTodayVi(s.nextDeliveryPreview),
      }))
      .filter(
        (item): item is { sub: SubscriptionSummaryItem; daysLeft: number } =>
          item.daysLeft !== null && item.daysLeft > 0,
      )
      .sort((a, b) => a.daysLeft - b.daysLeft);

    if (activeUpcoming.length === 0) return null;
    const nearest = activeUpcoming[0];
    const soonCount = activeUpcoming.filter((item) => item.daysLeft <= 3).length;
    return {
      totalActive: activeUpcoming.length,
      soonCount,
      nearestDays: nearest.daysLeft,
      nearestDate: formatShortDateVi(nearest.sub.nextDeliveryPreview),
      isUrgent: nearest.daysLeft <= 3,
    };
  }, [subscriptions]);

  const dueStoreId = singleReminderStore(dueSubscriptions);
  const dueStoreName = dueStoreId ? dueSubscriptions[0]?.storeName : null;

  const handleConfirmCancelOrder = async () => {
    if (!user?.user_id || !cancelTarget) return;
    setSaving(true);
    setError(null);
    try {
      const response = await storeFetch(
        `/api/orders/${encodeURIComponent(cancelTarget.order_id)}/cancel`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: user.user_id,
            note: "Hủy từ danh sách đơn hàng",
          }),
        },
      );
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(String(data.error ?? "Không thể hủy đơn hàng."));
      }

      const shortCode = cancelTarget.order_id.slice(0, 8).toUpperCase();
      setOrders((current) =>
        current.map((item) =>
          item.order_id === cancelTarget.order_id
            ? {
                ...item,
                status: "cancelled",
                status_label: "Đã hủy",
              }
            : item,
        ),
      );
      setCancelTarget(null);
      showToast({
        tone: "success",
        title: "Đã hủy đơn hàng",
        description: `Đơn #${shortCode} đã được hủy thành công.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Không thể hủy đơn hàng.";
      setError(msg);
      showToast({ tone: "error", title: "Không thể hủy đơn", description: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleBuyAgain = async (order: OrderItem) => {
    if (!user?.user_id) return;
    setReorderingOrderId(order.order_id);
    try {
      const detailRes = await storeFetch(
        `/api/orders/${encodeURIComponent(order.order_id)}?userId=${encodeURIComponent(user.user_id)}`,
        { cache: "no-store" },
      );
      if (!detailRes.ok) {
        throw new Error("Không thể đọc danh sách sản phẩm từ đơn hàng này.");
      }
      const detail = (await detailRes.json()) as OrderDetailMini;
      const items = detail.items ?? [];
      if (items.length === 0) {
        throw new Error("Đơn hàng này không có sản phẩm để mua lại.");
      }

      let addedCount = 0;
      let latestCart: { items?: Array<{ quantity?: number }> } | null = null;

      for (const item of items) {
        const res = await storeFetch("/api/cart", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: user.user_id,
            productId: item.product_id,
            quantity: Math.max(1, Number(item.quantity) || 1),
          }),
        });
        if (res.ok) {
          latestCart = (await res.json()) as {
            items?: Array<{ quantity?: number }>;
          };
          addedCount += 1;
        }
      }

      if (latestCart) {
        applyCartSnapshot(latestCart, true);
      }

      if (addedCount === 0) {
        showToast({
          tone: "error",
          title: "Không thể mua lại",
          description:
            "Các sản phẩm trong đơn này hiện tạm hết hàng tại cửa hàng.",
        });
        return;
      }

      const skipped = items.length - addedCount;
      showToast({
        tone: "success",
        title: "Đã thêm sản phẩm vào giỏ hàng",
        description:
          skipped > 0
            ? `Đã thêm ${addedCount} sản phẩm (${skipped} món hiện tạm hết hàng).`
            : `Đã thêm lại ${addedCount} sản phẩm từ đơn cũ.`,
      });
      router.push(commerceHref("/cart", storeId, "cart"));
    } catch (err) {
      showToast({
        tone: "error",
        title: "Chưa thể mua lại đơn này",
        description:
          err instanceof Error ? err.message : "Vui lòng thử lại sau.",
      });
    } finally {
      setReorderingOrderId(null);
    }
  };

  const handleAutoOrderSubscriptions = async () => {
    if (!user?.user_id || dueSubscriptions.length === 0) return;
    if (!dueStoreId) { router.push("/subscriptions"); return; }
    setAutoOrdering(true);
    try {
      let addedCount = 0;
      let latestCart: { items?: Array<{ quantity?: number }> } | null = null;
      for (const sub of dueSubscriptions) {
        const response = await fetchAtStore("/api/cart", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: user.user_id,
            productId: sub.productId,
            quantity: 1,
          }),
        }, dueStoreId);
        if (response.ok) {
          latestCart = (await response.json()) as {
            items?: Array<{ quantity?: number }>;
          };
          addedCount += 1;
        }
      }
      if (latestCart) {
        applyCartSnapshot(latestCart, true);
      }
      if (addedCount > 0) {
        showToast({
          tone: "success",
          title: "Đã thêm sản phẩm nhắc mua vào giỏ",
          description: `Đã thêm ${addedCount}/${dueSubscriptions.length} sản phẩm tại ${dueStoreName ?? "cửa hàng của lịch nhắc"}. Bạn kiểm tra giỏ trước khi đặt hàng nhé.`,
        });
        router.push(commerceHref("/cart", dueStoreId, "cart"));
      } else {
        showToast({
          tone: "error",
          title: "Không thể thêm đơn định kỳ",
          description: "Sản phẩm trong lịch định kỳ hiện tạm hết hàng.",
        });
      }
    } catch (err) {
      showToast({ tone: "error", title: "Chưa thêm được lịch nhắc vào giỏ", description: err instanceof Error ? err.message : "Vui lòng thử lại sau." });
    } finally {
      setAutoOrdering(false);
    }
  };

  const summaryCards: Array<{
    id: SummaryGroup;
    label: string;
    mobileLabel: string;
    count: number;
    Icon: typeof Package;
  }> = [
    {
      id: "all",
      label: "Tất cả đơn",
      mobileLabel: "Tất cả",
      count: counts.all,
      Icon: Package,
    },
    {
      id: "active",
      label: "Đang xử lý & giao",
      mobileLabel: "Đang xử lý",
      count: counts.active,
      Icon: Truck,
    },
    {
      id: "completed",
      label: "Hoàn thành",
      mobileLabel: "Hoàn thành",
      count: counts.completed,
      Icon: CheckCircle2,
    },
    {
      id: "cancelled",
      label: "Đã hủy",
      mobileLabel: "Đã hủy",
      count: counts.cancelled,
      Icon: XCircle,
    },
  ];

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <StorefrontPageHeader
          title="Đơn hàng của tôi"
          description="Theo dõi tiến độ giao hàng và lịch sử mua sắm của bạn."
          backHref={fromCart ? returnHref : "/dashboard"}
          backLabel={fromCart ? "Quay lại Giỏ hàng" : "Quay lại Trang chủ"}
          action={
            dueSubscriptions.length === 0 && !upcomingReminder ? (
              <div className={styles.headerActions}>
                <Link href="/subscriptions" className={styles.headerSubLink}>
                  <CalendarClock size={15} aria-hidden="true" />
                  <span>Đơn định kỳ</span>
                  {activeSubscriptionsCount > 0 ? (
                    <span className={styles.headerSubCount}>
                      {activeSubscriptionsCount}
                    </span>
                  ) : null}
                </Link>
              </div>
            ) : undefined
          }
        />

        <CommerceStorePicker />

        <main className={styles.main}>
          {dueSubscriptions.length > 0 ? (
            <section className={styles.dueBanner}>
              <div className={styles.reminderLeft}>
                <span className={styles.reminderIconWarn} aria-hidden="true">
                  <BellRing size={18} />
                </span>
                <div>
                  <p className={styles.dueTitle}>
                    Có {dueSubscriptions.length} lịch nhắc mua đến hạn hôm nay
                  </p>
                  <p className={styles.dueDesc}>
                    {dueStoreId
                      ? `Sản phẩm thuộc ${dueStoreName ?? "cửa hàng của lịch nhắc"}. Thêm vào giỏ để kiểm tra và đặt hàng.`
                      : "Mở danh sách lịch để chọn sản phẩm cần mua. Mỗi sản phẩm sẽ được thêm vào đúng giỏ hàng của cửa hàng đó."}
                  </p>
                </div>
              </div>
              <div className={styles.reminderActions}>
                {dueStoreId && <Link href="/subscriptions" className={styles.reminderManageLink}>
                  <span>Quản lý lịch</span>
                </Link>}
                <button
                  type="button"
                  className={styles.dueBtn}
                  onClick={() => void handleAutoOrderSubscriptions()}
                  disabled={autoOrdering}
                >
                  <span>
                    {autoOrdering ? "Đang thêm..." : dueStoreId ? "Thêm vào giỏ hàng" : "Chọn lịch cần mua"}
                  </span>
                </button>
              </div>
            </section>
          ) : upcomingReminder ? (
            <section
              className={`${styles.upcomingStrip} ${
                upcomingReminder.isUrgent ? styles.upcomingStripUrgent : ""
              }`}
              aria-label="Nhắc lịch đơn đặt định kỳ sắp tới"
            >
              <div className={styles.reminderLeft}>
                <span
                  className={
                    upcomingReminder.isUrgent
                      ? styles.reminderIconWarn
                      : styles.reminderIconCalm
                  }
                  aria-hidden="true"
                >
                  <BellRing size={17} />
                </span>
                <div>
                  <p className={styles.upcomingTitle}>
                    {upcomingReminder.isUrgent
                      ? `Nhắc sớm: Có ${upcomingReminder.soonCount} lịch nhắc mua trong ${upcomingReminder.nearestDays} ngày tới (${upcomingReminder.nearestDate})`
                      : `Bạn đang bật ${upcomingReminder.totalActive} lịch nhắc mua · Lần nhắc gần nhất vào ${upcomingReminder.nearestDate} (còn ${upcomingReminder.nearestDays} ngày)`}
                  </p>
                  <p className={styles.upcomingDesc}>
                    Kiểm tra trước để điều chỉnh hoặc tạm dừng kịp thời nếu kỳ
                    tới bạn chưa cần nhận hàng.
                  </p>
                </div>
              </div>
              <Link href="/subscriptions" className={styles.upcomingCta}>
                <span>Xem & quản lý</span>
                <ChevronRight size={14} aria-hidden="true" />
              </Link>
            </section>
          ) : null}

          <section
            className={styles.filterGrid}
            aria-label="Lọc đơn hàng theo nhóm trạng thái"
          >
            {summaryCards.map(({ id, label, mobileLabel, count, Icon }) => {
              const active = summaryGroup === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  className={`${styles.filterCard}${active ? ` ${styles.filterCardActive}` : ""}`}
                  onClick={() => {
                    setSummaryGroup(id);
                    if (id === "active") setActiveSubFilter("all_active");
                  }}
                >
                  <span className={styles.filterIconBox} aria-hidden="true">
                    <Icon size={19} />
                  </span>
                  <span className={styles.filterCopy}>
                    <span
                      className={`${styles.filterCount}${count === 0 ? ` ${styles.filterCountZero}` : ""}`}
                    >
                      {count}
                    </span>
                    <span className={styles.filterLabelDesktop}>{label}</span>
                    <span className={styles.filterLabelMobile}>
                      {mobileLabel}
                    </span>
                  </span>
                </button>
              );
            })}
          </section>

          {summaryGroup === "active" ? (
            <div
              className={styles.subFilterRow}
              role="group"
              aria-label="Lọc chi tiết trạng thái đang xử lý"
            >
              {(
                [
                  {
                    value: "all_active",
                    label: `Tất cả đang xử lý (${counts.active})`,
                  },
                  {
                    value: "pending",
                    label: `${STATUS_LABEL.pending} (${counts.byStatus.pending})`,
                  },
                  {
                    value: "confirmed",
                    label: `${STATUS_LABEL.confirmed} (${counts.byStatus.confirmed})`,
                  },
                  {
                    value: "preparing",
                    label: `${STATUS_LABEL.preparing} (${counts.byStatus.preparing})`,
                  },
                  {
                    value: "delivering",
                    label: `${STATUS_LABEL.delivering} (${counts.byStatus.delivering})`,
                  },
                ] as Array<{ value: ActiveSubFilter; label: string }>
              ).map((chip) => (
                <button
                  key={chip.value}
                  type="button"
                  className={`${styles.subChip}${activeSubFilter === chip.value ? ` ${styles.subChipActive}` : ""}`}
                  onClick={() => setActiveSubFilter(chip.value)}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          ) : null}

          {error ? (
            <p className={styles.errorBanner} role="alert">
              {error}
            </p>
          ) : null}

          {!initialized || selectionLoading || (isAuthenticated && storeId && loading) ? (
            <div className={styles.emptyCard} role="status">
              <p className={styles.emptySub}>Đang tải danh sách đơn hàng...</p>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className={styles.emptyCard}>
              <span className={styles.emptyIcon} aria-hidden="true">
                <Package size={24} />
              </span>
              <p className={styles.emptyTitle}>
                {summaryGroup === "all"
                  ? "Bạn chưa có đơn hàng nào"
                  : "Không có đơn hàng ở trạng thái này"}
              </p>
              <p className={styles.emptySub}>
                {summaryGroup === "all"
                  ? "Khám phá nông sản tươi sạch tại GreenPlus và đặt đơn đầu tiên của bạn nhé."
                  : "Chọn nhóm trạng thái khác ở phía trên để xem toàn bộ lịch sử đơn hàng."}
              </p>
              {summaryGroup === "all" ? (
                <Link href="/dashboard" className={styles.emptyCta}>
                  <span>Mua sắm ngay</span>
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              ) : null}
            </div>
          ) : (
            ORDER_STATUS_SEQUENCE.map((status) => {
              const sectionOrders = groupedOrders[status];
              if (sectionOrders.length === 0) return null;

              return (
                <section key={status} className={styles.statusSection}>
                  <h2 className={styles.sectionHeading}>
                    {STATUS_GROUP_HEADING[status]} ({sectionOrders.length})
                  </h2>
                  <div className={styles.orderGrid}>
                    {sectionOrders.map((order) => {
                      const previewItems = order.preview_items ?? [];
                      const firstItem = previewItems[0] ?? null;
                      const totalItemTypes =
                        order.item_count && order.item_count > 0
                          ? order.item_count
                          : previewItems.length ||
                            (order.preview_images?.length ?? 0);
                      const extraItemsCount = Math.max(0, totalItemTypes - 1);
                      const fallbackImg = (order.preview_images ?? [])[0] ?? "";
                      const shortCode = order.order_id
                        .slice(0, 8)
                        .toUpperCase();
                      const isReordering = reorderingOrderId === order.order_id;

                      return (
                        <article
                          key={order.order_id}
                          className={`${styles.orderCard}${order.status === "cancelled" ? ` ${styles.orderCardCancelled}` : ""}`}
                          onClick={() =>
                            router.push(commerceHref(`/orders/${order.order_id}`, storeId, "orders"))
                          }
                        >
                          <div className={styles.orderTop}>
                            <div className={styles.orderIdWrap}>
                              <span className={styles.orderCode}>
                                Đơn #{shortCode}
                              </span>
                              <span
                                className={styles.orderDot}
                                aria-hidden="true"
                              >
                                ·
                              </span>
                              <span className={styles.orderDate}>
                                {formatDateTime(order.order_date)}
                              </span>
                            </div>
                            <span
                              className={`${styles.statusBadge} ${getStatusBadgeClass(order.status)}`}
                            >
                              {STATUS_LABEL[order.status]}
                            </span>
                          </div>

                          <div className={styles.orderMiddle}>
                            <div className={styles.itemLead}>
                              {firstItem?.image_url || fallbackImg ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={firstItem?.image_url || fallbackImg}
                                  alt={firstItem?.product_name ?? "Sản phẩm"}
                                  className={styles.previewThumb}
                                />
                              ) : (
                                <div className={styles.previewThumb}>GP</div>
                              )}

                              <div className={styles.itemSummaryCopy}>
                                {firstItem ? (
                                  <Link
                                    href={commerceHref(`/product-detail/${firstItem.product_id}?backTo=${encodeURIComponent("/orders")}`, storeId, "orders")}
                                    className={styles.itemLeadName}
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    {firstItem.product_name ??
                                      "Sản phẩm nông sản"}
                                  </Link>
                                ) : (
                                  <p className={styles.itemLeadName}>
                                    Đơn hàng GreenPlus
                                  </p>
                                )}

                                <div className={styles.itemLeadMetaRow}>
                                  {firstItem ? (
                                    <span>
                                      SL: {firstItem.quantity} ·{" "}
                                      {formatPrice(firstItem.price)}
                                    </span>
                                  ) : null}
                                  {extraItemsCount > 0 ? (
                                    <span className={styles.extraItemsPill}>
                                      +{extraItemsCount} món khác
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>

                            <div className={styles.amountWrap}>
                              <p className={styles.amountValue}>
                                {formatPrice(order.total_amount)}
                              </p>
                              <p className={styles.amountLabel}>
                                {order.delivery_fee > 0
                                  ? `Gồm ship ${formatPrice(order.delivery_fee)}`
                                  : "Tổng thanh toán"}
                              </p>
                            </div>
                          </div>

                          {order.delivery_address ? (
                            <p
                              className={styles.addressLine}
                              title={order.delivery_address}
                            >
                              <MapPin size={13} aria-hidden="true" />
                              <span>{order.delivery_address}</span>
                            </p>
                          ) : null}

                          <div
                            className={styles.actionsRow}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span className={styles.footerMeta}>
                              {totalItemTypes > 0
                                ? `${totalItemTypes} mặt hàng · COD`
                                : "Thanh toán COD"}
                            </span>
                            <div className={styles.actionBtnGroup}>
                              {order.status === "pending" ? (
                              <>
                                <button
                                  type="button"
                                  className={styles.btnDanger}
                                  onClick={() => setCancelTarget(order)}
                                >
                                  Hủy đơn
                                </button>
                                <button
                                  type="button"
                                  className={styles.btnPrimary}
                                  onClick={() =>
                                    router.push(
                                      commerceHref(`/orders/${encodeURIComponent(order.order_id)}?mode=track`, storeId, "orders"),
                                    )
                                  }
                                >
                                  Theo dõi đơn
                                </button>
                              </>
                            ) : order.status === "confirmed" ||
                              order.status === "preparing" ||
                              order.status === "delivering" ? (
                              <>
                                <button
                                  type="button"
                                  className={styles.btnSecondary}
                                  onClick={() =>
                                    router.push(
                                      commerceHref(`/orders/${encodeURIComponent(order.order_id)}?mode=contact`, storeId, "orders"),
                                    )
                                  }
                                >
                                  Liên hệ cửa hàng
                                </button>
                                <button
                                  type="button"
                                  className={styles.btnPrimary}
                                  onClick={() =>
                                    router.push(
                                      commerceHref(`/orders/${encodeURIComponent(order.order_id)}?mode=track`, storeId, "orders"),
                                    )
                                  }
                                >
                                  Theo dõi đơn
                                </button>
                              </>
                            ) : order.status === "completed" ? (
                              <>
                                <button
                                  type="button"
                                  className={styles.btnSecondary}
                                  onClick={() =>
                                    router.push(
                                      commerceHref(`/orders/${encodeURIComponent(order.order_id)}?mode=review`, storeId, "orders"),
                                    )
                                  }
                                >
                                  Đánh giá
                                </button>
                                <button
                                  type="button"
                                  className={styles.btnSecondary}
                                  onClick={() =>
                                    router.push(
                                      commerceHref(`/complaints?orderId=${encodeURIComponent(order.order_id)}`, storeId, "orders"),
                                    )
                                  }
                                >
                                  Khiếu nại
                                </button>
                                <button
                                  type="button"
                                  className={styles.btnPrimary}
                                  disabled={isReordering}
                                  onClick={() => void handleBuyAgain(order)}
                                >
                                  <RotateCcw size={14} aria-hidden="true" />
                                  <span>
                                    {isReordering ? "Đang thêm..." : "Mua lại"}
                                  </span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className={styles.btnPrimary}
                                disabled={isReordering}
                                onClick={() => void handleBuyAgain(order)}
                              >
                                <RotateCcw size={14} aria-hidden="true" />
                                <span>
                                  {isReordering ? "Đang thêm..." : "Mua lại"}
                                </span>
                              </button>
                            )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </main>

        <ConfirmationDialog
          open={Boolean(cancelTarget)}
          title="Xác nhận hủy đơn hàng"
          message={
            cancelTarget
              ? `Bạn có chắc muốn hủy đơn #${cancelTarget.order_id.slice(0, 8).toUpperCase()}? Hành động này sẽ cập nhật trạng thái đơn và thanh toán.`
              : ""
          }
          confirmLabel="Hủy đơn"
          cancelLabel="Giữ lại"
          confirmTone="danger"
          busy={saving}
          onCancel={() => {
            if (!saving) setCancelTarget(null);
          }}
          onConfirm={() => void handleConfirmCancelOrder()}
        />
      </div>
    </div>
  );
}
