"use client";

import LiveDeliveryPosition from "./LiveDeliveryPosition";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Banknote,
  Check,
  ChevronRight,
  ChevronUp,
  Clock,
  Headphones,
  MapPin,
  Package,
  RotateCcw,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import { useAuthStore } from "@/lib/stores/authStore";
import { useCartUiStore } from "@/lib/stores/cartUiStore";
import { useCurrentStore } from "../../stores/useCurrentStore";
import { commerceHref } from "@/lib/stores/commerce-selection";
import NavigationBar from "../../dashboard/components/NavigationBar";
import { acquireBodyScrollLock } from "../../shared/body-scroll-lock";
import ConfirmationDialog from "../../shared/components/ConfirmationDialog";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import CustomerSupportLink from "../../shared/components/CustomerSupportLink";
import { StorefrontArt } from "../../shared/components/StorefrontProductCard";
import CommerceStorePicker from "../../stores/CommerceStorePicker";
import styles from "./OrderDetail.module.css";

type OrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "delivering"
  | "completed"
  | "cancelled";
type PaymentStatus = "pending" | "paid" | "failed" | "cancelled" | "unknown";
type PaymentMethod = "cod" | "momo" | "vnpay" | "bank_transfer" | "unknown";

type OrderItemDetail = {
  order_item_id: string;
  product_id: string;
  batch_id: string;
  quantity: number;
  price: number;
  product_name: string | null;
  product_image_url: string | null;
  note: string | null;
};

type OrderDetailResponse = {
  order_id: string;
  user_id: string;
  order_date: string;
  order_status: OrderStatus;
  order_status_label: string;
  shipping_status: string;
  payment_status: PaymentStatus;
  payment_method: PaymentMethod;
  items: OrderItemDetail[];
  total_amount: number;
  delivery_address: string;
  delivery_fee: number;
  note: string | null;
};

const STEP_FLOW: Array<{
  key: OrderStatus;
  label: string;
  defaultMeta: string;
}> = [
  {
    key: "pending",
    label: "Đơn hàng đã đặt",
    defaultMeta: "Đơn hàng đã được tiếp nhận tại cửa hàng",
  },
  {
    key: "confirmed",
    label: "Đã xác nhận",
    defaultMeta: "Cửa hàng đã xác nhận và lên lịch chuẩn bị",
  },
  {
    key: "preparing",
    label: "Đang chuẩn bị",
    defaultMeta: "Sản phẩm đang được đóng gói tươi mới",
  },
  {
    key: "delivering",
    label: "Đang giao hàng",
    defaultMeta: "Nhân viên giao hàng đang trên đường đến bạn",
  },
  {
    key: "completed",
    label: "Giao hàng thành công",
    defaultMeta: "Đơn hàng đã được giao hoàn tất",
  },
];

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

function getMethodLabel(method: PaymentMethod): string {
  if (method === "cod") return "Thanh toán khi nhận hàng (COD)";
  if (method === "momo") return "Ví MoMo";
  if (method === "vnpay") return "VNPay";
  if (method === "bank_transfer") return "Chuyển khoản ngân hàng";
  return "Thanh toán tại cửa hàng / khi nhận hàng";
}

function getPaymentStatusLabel(
  status: PaymentStatus,
  method: PaymentMethod,
): string {
  if (status === "paid") return "Đã thanh toán";
  if (status === "cancelled") return "Đã hủy thanh toán";
  if (status === "failed") return "Thanh toán chưa thành công";
  if (status === "pending") {
    return method === "cod" ? "Thanh toán khi nhận hàng" : "Chờ xác nhận";
  }
  return "Đang cập nhật";
}

function getPaymentBadgeClass(status: PaymentStatus): string {
  if (status === "paid") return styles.badgePaid;
  if (status === "pending") return styles.badgePending;
  if (status === "failed") return styles.badgeDanger;
  return styles.badgeMuted;
}

export default function OrderDetail() {
  const router = useRouter();
  const params = useParams<{ orderId: string }>();
  const searchParams = useSearchParams();
  const initialized = useAuthStore((state) => state.initialized);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const { storeId, storeFetch, loading: selectionLoading } = useCurrentStore();
  const applyCartSnapshot = useCartUiStore((state) => state.applyCartSnapshot);
  const showToast = useCartUiStore((state) => state.showToast);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [paymentStarting, setPaymentStarting] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<OrderDetailResponse | null>(null);
  const [cancelPromptOpen, setCancelPromptOpen] = useState(false);
  const [mobilePaySheetOpen, setMobilePaySheetOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);

  useEffect(() => {
    if (!mobilePaySheetOpen) return;
    const release = acquireBodyScrollLock();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobilePaySheetOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      release();
    };
  }, [mobilePaySheetOpen]);
  const [reviewTarget, setReviewTarget] = useState<OrderItemDetail | null>(
    null,
  );
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewedProductIds, setReviewedProductIds] = useState<
    Record<string, boolean>
  >({});


  useEffect(() => {
    if (!initialized) return;
    if (!isAuthenticated || !user?.user_id) {
      router.replace("/login");
      return;
    }
    if (!storeId) return;

    const orderId = String(params?.orderId ?? "").trim();
    if (!orderId) return;

    const controller = new AbortController();
    const loadDetail = async () => {
      setDetail(null);
      setLoading(true);
      setError(null);
      try {
        const response = await storeFetch(
          `/api/orders/${encodeURIComponent(orderId)}?userId=${encodeURIComponent(user.user_id)}`,
          { signal: controller.signal, cache: "no-store" },
        );
        const data = (await response.json()) as
          | OrderDetailResponse
          | { error?: string };
        if (!response.ok) {
          const msg =
            typeof data === "object" && data && "error" in data
              ? String(data.error ?? "")
              : "";
          throw new Error(msg || "Không thể tải chi tiết đơn hàng.");
        }
        const resolved = data as OrderDetailResponse;
        if (!controller.signal.aborted) {
          setDetail(resolved);
          if (
            resolved.order_status === "completed" &&
            searchParams.get("mode") === "review" &&
            resolved.items.length > 0
          ) {
            setReviewTarget(resolved.items[0]);
            setReviewRating(5);
            setReviewComment("");
            setReviewError(null);
            setReviewOpen(true);
          }
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        if (!controller.signal.aborted) {
          setDetail(null);
          setError(
            err instanceof Error
              ? err.message
              : "Không thể tải chi tiết đơn hàng.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void loadDetail();
    return () => controller.abort();
  }, [
    initialized,
    isAuthenticated,
    params?.orderId,
    refreshToken,
    storeId,
    storeFetch,
    router,
    user?.user_id,
    searchParams,
  ]);

  const itemTotal = useMemo(() => {
    if (!detail) return 0;
    return Math.max(detail.total_amount - detail.delivery_fee, 0);
  }, [detail]);

  const startOnlinePayment = async (provider: "momo" | "vnpay") => {
    if (!detail || !storeId || paymentStarting) return;
    setPaymentStarting(true);
    setPaymentError(null);
    try {
      const requestKey = crypto.randomUUID();
      const response = await storeFetch("/api/payments/session", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": requestKey },
        body: JSON.stringify({ orderId: detail.order_id, storeId, provider, requestKey }),
        cache: "no-store",
      });
      const data = await response.json() as { payUrl?: string; error?: string };
      if (!response.ok || !data.payUrl) throw new Error(data.error || "Không thể mở cổng thanh toán.");
      window.location.assign(data.payUrl);
    } catch (cause) {
      setPaymentError(cause instanceof Error ? cause.message : "Không thể mở cổng thanh toán.");
      setPaymentStarting(false);
    }
  };

  const currentStepIndex = useMemo(() => {
    if (!detail || detail.order_status === "cancelled") return -1;
    const idx = STEP_FLOW.findIndex((s) => s.key === detail.order_status);
    return idx >= 0 ? idx : 0;
  }, [detail]);

  const canCancel = Boolean(
    detail &&
      (detail.order_status === "pending" ||
        detail.order_status === "confirmed"),
  );

  const handleCancelOrder = async () => {
    if (!user?.user_id || !detail || !canCancel) return;
    setSaving(true);
    try {
      const response = await storeFetch(
        `/api/orders/${encodeURIComponent(detail.order_id)}/cancel`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: user.user_id,
            note: "Hủy từ màn hình chi tiết đơn hàng",
          }),
        },
      );
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(String(data.error ?? "Không thể hủy đơn hàng."));
      }
      setCancelPromptOpen(false);
      showToast({
        tone: "success",
        title: "Đã hủy đơn hàng",
        description: `Đơn #${detail.order_id.slice(0, 8).toUpperCase()} đã được hủy.`,
      });
      setRefreshToken((v) => v + 1);
    } catch (err) {
      showToast({
        tone: "error",
        title: "Không thể hủy đơn hàng",
        description:
          err instanceof Error ? err.message : "Vui lòng thử lại sau.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleBuyAgain = async () => {
    if (!user?.user_id || !detail || detail.items.length === 0) return;
    setReordering(true);
    try {
      let addedCount = 0;
      let latestCart: { items?: Array<{ quantity?: number }> } | null = null;
      for (const item of detail.items) {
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
          description: "Các sản phẩm trong đơn này hiện tạm hết hàng.",
        });
        return;
      }
      showToast({
        tone: "success",
        title: "Đã thêm lại vào giỏ hàng",
        description: `Đã thêm ${addedCount} sản phẩm từ đơn hàng cũ.`,
      });
      router.push(commerceHref("/cart", storeId, "cart"));
    } finally {
      setReordering(false);
    }
  };

  const handleSubmitReview = async () => {
    if (!user?.user_id || !reviewTarget) return;
    if (reviewRating < 1 || reviewRating > 5) {
      setReviewError("Điểm đánh giá phải từ 1 đến 5 sao.");
      return;
    }

    setReviewSaving(true);
    setReviewError(null);
    try {
      const response = await storeFetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.user_id,
          productId: reviewTarget.product_id,
          rating: reviewRating,
          comment: reviewComment.trim(),
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(String(data.error ?? "Không thể gửi đánh giá."));
      }
      setReviewedProductIds((prev) => ({
        ...prev,
        [reviewTarget.product_id]: true,
      }));
      setReviewOpen(false);
      showToast({
        tone: "success",
        title: "Cảm ơn bạn đã đánh giá!",
        description: `Đánh giá cho ${reviewTarget.product_name ?? "sản phẩm"} đã được ghi nhận.`,
      });
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : "Không thể gửi đánh giá.",
      );
    } finally {
      setReviewSaving(false);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <StorefrontPageHeader
          title={
            detail
              ? `Đơn hàng #${detail.order_id.slice(0, 8).toUpperCase()}`
              : "Chi tiết đơn hàng"
          }
          description={
            detail ? `Đặt lúc ${formatDateTime(detail.order_date)}` : undefined
          }
          backHref="/orders"
          backLabel="Quay lại Đơn hàng"
        />

        <CommerceStorePicker />

        <main className={styles.main}>
          {loading || selectionLoading ? (
            <p className={styles.statusMessage} role="status">
              Đang tải chi tiết đơn hàng...
            </p>
          ) : error ? (
            <p className={styles.errorBanner} role="alert">
              {error}
            </p>
          ) : !detail ? (
            <p className={styles.statusMessage}>
              Không tìm thấy thông tin đơn hàng.
            </p>
          ) : (
            <>
              {detail.order_status === "delivering" ? (
                <section className={styles.deliveryBanner}>
                  <span className={styles.bannerIcon} aria-hidden="true">
                    <Truck size={22} />
                  </span>
                  <div>
                    <p className={styles.bannerTitle}>
                      Đơn hàng đang trên đường giao đến bạn
                    </p>
                    <p className={styles.bannerSub}>
                      Nhân viên giao hàng của cửa hàng sẽ liên hệ qua số điện
                      thoại của bạn khi tới điểm nhận.
                    </p>
                    {storeId && <LiveDeliveryPosition key={`${storeId}/${detail.order_id}`} orderId={detail.order_id} storeId={storeId} />}
                  </div>
                </section>
              ) : detail.order_status === "cancelled" ? (
                <section className={styles.cancelledBanner}>
                  <span
                    className={`${styles.bannerIcon} ${styles.bannerIconDanger}`}
                    aria-hidden="true"
                  >
                    <XCircle size={22} />
                  </span>
                  <div>
                    <p className={styles.bannerTitle}>Đơn hàng này đã bị hủy</p>
                    <p className={styles.bannerSub}>
                      Bạn có thể bấm &ldquo;Mua lại đơn này&rdquo; để thêm nhanh
                      các sản phẩm còn hàng vào giỏ.
                    </p>
                  </div>
                </section>
              ) : null}

              <div className={styles.detailLayout}>
                <div className={styles.leftColumn}>
                  <CustomerSupportLink href={commerceHref(`/support?orderId=${encodeURIComponent(detail.order_id)}`, storeId, "orders")} className={styles.btnSecondary}>
                    <Headphones size={17} aria-hidden="true" />
                    <span>Liên hệ về đơn này</span>
                  </CustomerSupportLink>
                  {detail.order_status !== "cancelled" ? (
                    <section className={styles.card}>
                      <h2 className={styles.cardTitle}>
                        <Clock size={17} aria-hidden="true" />
                        <span>Tiến độ đơn hàng</span>
                      </h2>
                      <ol className={styles.timeline}>
                        {STEP_FLOW.map((step, index) => {
                          const isDone = index < currentStepIndex;
                          const isActive = index === currentStepIndex;
                          const isLast = index === STEP_FLOW.length - 1;
                          return (
                            <li key={step.key} className={styles.timelineStep}>
                              <div
                                className={styles.timelineRail}
                                aria-hidden="true"
                              >
                                <span
                                  className={`${styles.timelineDot}${
                                    isDone
                                      ? ` ${styles.timelineDotDone}`
                                      : isActive
                                        ? ` ${styles.timelineDotActive}`
                                        : ""
                                  }`}
                                >
                                  {isDone ? (
                                    <Check size={14} strokeWidth={2.8} />
                                  ) : isActive ? (
                                    <Check size={13} strokeWidth={2.5} />
                                  ) : null}
                                </span>
                                {!isLast ? (
                                  <span
                                    className={`${styles.timelineLine}${isDone ? ` ${styles.timelineLineDone}` : ""}`}
                                  />
                                ) : null}
                              </div>
                              <div className={styles.timelineCopy}>
                                <p
                                  className={`${styles.timelineTitle}${
                                    isActive
                                      ? ` ${styles.timelineTitleActive}`
                                      : isDone
                                        ? ` ${styles.timelineTitleDone}`
                                        : ""
                                  }`}
                                >
                                  {step.label}
                                </p>
                                <p className={styles.timelineMeta}>
                                  {step.defaultMeta}
                                </p>
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    </section>
                  ) : null}

                  <section className={styles.card}>
                    <h2 className={styles.cardTitle}>
                      <Package size={17} aria-hidden="true" />
                      <span>Sản phẩm đã đặt ({detail.items.length})</span>
                    </h2>

                    {detail.items.map((item) => {
                      const reviewed = Boolean(
                        reviewedProductIds[item.product_id],
                      );
                      const productHref = commerceHref(`/product-detail/${item.product_id}?backTo=${encodeURIComponent(commerceHref(`/orders/${detail.order_id}`, storeId, "orders"))}`, storeId, "orders");
                      return (
                        <div key={item.order_item_id} className={styles.itemRow}>
                          <Link
                            href={productHref}
                            className={styles.itemThumb}
                            aria-label={`Xem chi tiết ${item.product_name ?? "sản phẩm"}`}
                          >
                            {item.product_image_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.product_image_url}
                                alt={item.product_name ?? "Sản phẩm"}
                              />
                            ) : (
                              <StorefrontArt
                                name={item.product_name ?? "Sản phẩm"}
                              />
                            )}
                          </Link>

                          <div className={styles.itemBody}>
                            <div className={styles.itemHeaderRow}>
                              <Link
                                href={productHref}
                                className={styles.itemName}
                              >
                                {item.product_name ?? "Sản phẩm"}
                              </Link>
                              <Link
                                href={productHref}
                                className={styles.viewProductLink}
                              >
                                <span>Xem chi tiết</span>
                                <ChevronRight size={14} aria-hidden="true" />
                              </Link>
                            </div>
                            {item.note ? (
                              <p className={styles.itemMeta}>
                                Ghi chú: {item.note}
                              </p>
                            ) : null}
                            <div className={styles.itemBottom}>
                              <p className={styles.itemMeta}>
                                {formatPrice(item.price)} × {item.quantity}
                              </p>
                              <p className={styles.itemPrice}>
                                {formatPrice(item.price * item.quantity)}
                              </p>
                            </div>

                            {detail.order_status === "completed" ? (
                              <button
                                type="button"
                                className={`${styles.reviewBtn}${reviewed ? ` ${styles.reviewBtnDone}` : ""}`}
                                disabled={reviewSaving || reviewed}
                                onClick={() => {
                                  setReviewTarget(item);
                                  setReviewRating(5);
                                  setReviewComment("");
                                  setReviewError(null);
                                  setReviewOpen(true);
                                }}
                              >
                                {reviewed ? "Đã đánh giá" : "Đánh giá sản phẩm"}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </section>
                </div>

                <aside className={styles.rightColumn}>
                  <section
                    className={`${styles.card} ${styles.desktopPaymentCard}`}
                  >
                    <h2 className={styles.cardTitle}>
                      <MapPin size={17} aria-hidden="true" />
                      <span>Thông tin nhận hàng</span>
                    </h2>
                    <p className={styles.addressName}>
                      {user?.name ?? "Khách hàng"}
                      {user?.phone ? ` • ${user.phone}` : ""}
                    </p>
                    <p className={styles.addressText}>
                      {detail.delivery_address}
                    </p>
                    {detail.note ? (
                      <div className={styles.orderNoteBox}>
                        <strong>Ghi chú đơn hàng:</strong> {detail.note}
                      </div>
                    ) : null}
                  </section>

                  <section
                    className={`${styles.card} ${styles.desktopPaymentCard}`}
                  >
                    <h2 className={styles.cardTitle}>
                      <Banknote size={17} aria-hidden="true" />
                      <span>Thanh toán & Tổng tiền</span>
                    </h2>

                    <p className={styles.summaryRow}>
                      <span>Tổng tiền hàng</span>
                      <span className={styles.summaryVal}>
                        {formatPrice(itemTotal)}
                      </span>
                    </p>
                    <p className={styles.summaryRow}>
                      <span>Phí vận chuyển</span>
                      <span className={styles.summaryVal}>
                        {formatPrice(detail.delivery_fee)}
                      </span>
                    </p>
                    <p className={styles.promoHint}>
                      Đơn giá từng sản phẩm đã bao gồm ưu đãi khuyến mãi (nếu
                      có) tại thời điểm đặt hàng.
                    </p>
                    <p className={styles.summaryTotal}>
                      <span>Thành tiền</span>
                      <span className={styles.summaryTotalVal}>
                        {formatPrice(detail.total_amount)}
                      </span>
                    </p>

                    <div className={styles.paymentStatusBox}>
                      <div className={styles.paymentTopRow}>
                        <p className={styles.paymentMethodText}>
                          {getMethodLabel(detail.payment_method)}
                        </p>
                        <span
                          className={`${styles.paymentBadge} ${getPaymentBadgeClass(detail.payment_status)}`}
                        >
                          {getPaymentStatusLabel(
                            detail.payment_status,
                            detail.payment_method,
                          )}
                        </span>
                      </div>

                      {detail.order_status !== "cancelled" &&
                      detail.payment_status === "pending" ? (
                        <p className={styles.paymentNote}>
                          {detail.payment_method === "cod"
                            ? "Bạn thanh toán tiền mặt trực tiếp cho nhân viên giao hàng khi nhận đơn. Trạng thái sẽ tự cập nhật thành Đã thanh toán sau khi hoàn tất thu hộ."
                            : "Trạng thái thanh toán sẽ tự động cập nhật ngay khi cửa hàng hoặc cổng thanh toán xác nhận giao dịch."}
                        </p>
                      ) : null}
                      {detail.order_status !== "cancelled" && detail.payment_status !== "paid" ? (
                        <div className={styles.actionsPair}>
                          <button type="button" className={styles.btnSecondary} onClick={() => void startOnlinePayment("momo")} disabled={paymentStarting}>
                            {paymentStarting ? "Đang kết nối..." : "Thanh toán MoMo"}
                          </button>
                          <button type="button" className={styles.btnSecondary} onClick={() => void startOnlinePayment("vnpay")} disabled={paymentStarting}>
                            {paymentStarting ? "Đang kết nối..." : "Thanh toán VNPay"}
                          </button>
                        </div>
                      ) : null}
                      {paymentError ? <p role="alert" className={styles.paymentNote}>{paymentError}</p> : null}
                    </div>

                    <div className={styles.actionsStack}>
                      {detail.order_status === "completed" ||
                      detail.order_status === "cancelled" ? (
                        <button
                          type="button"
                          className={styles.btnPrimary}
                          onClick={() => void handleBuyAgain()}
                          disabled={reordering}
                        >
                          <RotateCcw size={16} aria-hidden="true" />
                          <span>
                            {reordering
                              ? "Đang thêm vào giỏ..."
                              : "Mua lại đơn này"}
                          </span>
                        </button>
                      ) : (
                        <Link href="/orders" className={styles.btnPrimary}>
                          <span>Quay lại danh sách đơn hàng</span>
                        </Link>
                      )}

                      <div className={styles.actionsPair}>
                        <Link
                          href={commerceHref(`/complaints?orderId=${encodeURIComponent(detail.order_id)}`, storeId, "orders")}
                          className={styles.btnSecondary}
                        >
                          <AlertCircle size={15} aria-hidden="true" />
                          <span>Khiếu nại</span>
                        </Link>
                        <button
                          type="button"
                          className={styles.btnDanger}
                          disabled={saving || !canCancel}
                          onClick={() => setCancelPromptOpen(true)}
                        >
                          <span>Hủy đơn hàng</span>
                        </button>
                      </div>
                    </div>
                  </section>
                </aside>
              </div>
            </>
          )}
        </main>

        {reviewOpen && reviewTarget ? (
          <div
            className={styles.modalOverlay}
            role="dialog"
            aria-modal="true"
            aria-label="Đánh giá sản phẩm"
            onClick={() => {
              if (!reviewSaving) setReviewOpen(false);
            }}
          >
            <section
              className={styles.modalCard}
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className={styles.modalTitle}>Đánh giá sản phẩm</h3>
              <p className={styles.modalSub}>
                {reviewTarget.product_name ?? "Sản phẩm"}
              </p>

              <div className={styles.starRow} role="group" aria-label="Chọn số sao">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    className={`${styles.starBtn}${star <= reviewRating ? ` ${styles.starBtnActive}` : ""}`}
                    onClick={() => setReviewRating(star)}
                    disabled={reviewSaving}
                    aria-label={`Đánh giá ${star} sao`}
                  >
                    ★
                  </button>
                ))}
              </div>

              <textarea
                className={styles.textarea}
                placeholder="Chia sẻ cảm nhận về độ tươi ngon của sản phẩm (không bắt buộc)..."
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                disabled={reviewSaving}
              />

              {reviewError ? (
                <p className={styles.errorBanner}>{reviewError}</p>
              ) : null}

              <div className={styles.actionsPair}>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  disabled={reviewSaving}
                  onClick={() => setReviewOpen(false)}
                >
                  Đóng
                </button>
                <button
                  type="button"
                  className={styles.btnPrimary}
                  disabled={reviewSaving}
                  onClick={() => void handleSubmitReview()}
                >
                  {reviewSaving ? "Đang gửi..." : "Gửi đánh giá"}
                </button>
              </div>
            </section>
          </div>
        ) : null}

        {/* Mobile Payment & Actions Bottom Sheet (chỉ hiển thị <= 1023px) */}
        {mobilePaySheetOpen && detail ? (
          <>
            <div
              className={styles.mobileSheetBackdrop}
              aria-hidden="true"
              onClick={() => setMobilePaySheetOpen(false)}
            />
            <section
              className={styles.mobileSheet}
              role="dialog"
              aria-modal="true"
              aria-label="Thanh toán và thao tác đơn hàng"
            >
              <div className={styles.mobileSheetHandleWrap} aria-hidden="true">
                <span className={styles.mobileSheetHandle} />
              </div>
              <div className={styles.mobileSheetHeader}>
                <h2 className={styles.mobileSheetTitle}>
                  Thanh toán & Tổng tiền
                </h2>
                <button
                  type="button"
                  className={styles.mobileSheetClose}
                  aria-label="Đóng chi tiết thanh toán"
                  onClick={() => setMobilePaySheetOpen(false)}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              <div className={styles.mobileSheetBody}>
                <div className={styles.mobileSheetAddressBox}>
                  <p className={styles.mobileSheetSectionLabel}>
                    <MapPin size={14} aria-hidden="true" />
                    <span>Thông tin nhận hàng</span>
                  </p>
                  <p className={styles.addressName}>
                    {user?.name ?? "Khách hàng"}
                    {user?.phone ? ` • ${user.phone}` : ""}
                  </p>
                  <p className={styles.addressText}>
                    {detail.delivery_address}
                  </p>
                  {detail.note ? (
                    <div className={styles.orderNoteBox}>
                      <strong>Ghi chú đơn hàng:</strong> {detail.note}
                    </div>
                  ) : null}
                </div>

                <p className={styles.summaryRow}>
                  <span>Tổng tiền hàng</span>
                  <span className={styles.summaryVal}>
                    {formatPrice(itemTotal)}
                  </span>
                </p>
                <p className={styles.summaryRow}>
                  <span>Phí vận chuyển</span>
                  <span className={styles.summaryVal}>
                    {formatPrice(detail.delivery_fee)}
                  </span>
                </p>
                <p className={styles.promoHint}>
                  Đơn giá từng sản phẩm đã bao gồm ưu đãi khuyến mãi (nếu có)
                  tại thời điểm đặt hàng.
                </p>
                <p className={styles.summaryTotal}>
                  <span>Thành tiền</span>
                  <span className={styles.summaryTotalVal}>
                    {formatPrice(detail.total_amount)}
                  </span>
                </p>

                <div className={styles.paymentStatusBox}>
                  <div className={styles.paymentTopRow}>
                    <p className={styles.paymentMethodText}>
                      {getMethodLabel(detail.payment_method)}
                    </p>
                    <span
                      className={`${styles.paymentBadge} ${getPaymentBadgeClass(detail.payment_status)}`}
                    >
                      {getPaymentStatusLabel(
                        detail.payment_status,
                        detail.payment_method,
                      )}
                    </span>
                  </div>
                  {detail.order_status !== "cancelled" &&
                  detail.payment_status === "pending" ? (
                    <p className={styles.paymentNote}>
                      {detail.payment_method === "cod"
                        ? "Thanh toán tiền mặt trực tiếp cho nhân viên giao hàng khi nhận đơn."
                        : "Trạng thái sẽ tự động cập nhật sau khi cổng thanh toán xác nhận."}
                    </p>
                  ) : null}
                  {detail.order_status !== "cancelled" && detail.payment_status !== "paid" ? (
                    <div className={styles.actionsPair}>
                      <button type="button" className={styles.btnSecondary} onClick={() => void startOnlinePayment("momo")} disabled={paymentStarting}>
                        {paymentStarting ? "Đang kết nối..." : "Thanh toán MoMo"}
                      </button>
                      <button type="button" className={styles.btnSecondary} onClick={() => void startOnlinePayment("vnpay")} disabled={paymentStarting}>
                        {paymentStarting ? "Đang kết nối..." : "Thanh toán VNPay"}
                      </button>
                    </div>
                  ) : null}
                  {paymentError ? <p role="alert" className={styles.paymentNote}>{paymentError}</p> : null}
                </div>

                <div className={styles.actionsPair}>
                  <Link
                    href={commerceHref(`/complaints?orderId=${encodeURIComponent(detail.order_id)}`, storeId, "orders")}
                    className={styles.btnSecondary}
                    onClick={() => setMobilePaySheetOpen(false)}
                  >
                    <AlertCircle size={15} aria-hidden="true" />
                    <span>Khiếu nại</span>
                  </Link>
                  <button
                    type="button"
                    className={styles.btnDanger}
                    disabled={saving || !canCancel}
                    onClick={() => {
                      setMobilePaySheetOpen(false);
                      setCancelPromptOpen(true);
                    }}
                  >
                    <span>Hủy đơn hàng</span>
                  </button>
                </div>
              </div>
            </section>
          </>
        ) : null}

        {/* Mobile Sticky Order Payment Bar (chỉ hiển thị <= 1023px) */}
        {!loading && detail ? (
          <div
            className={styles.mobileOrderBar}
            role="region"
            aria-label="Tổng tiền và thao tác đơn hàng"
          >
            <button
              type="button"
              className={styles.mobileOrderTotalBtn}
              aria-expanded={mobilePaySheetOpen}
              onClick={() => setMobilePaySheetOpen((prev) => !prev)}
            >
              <span className={styles.mobileOrderLabelRow}>
                <span>Thành tiền</span>
                <ChevronUp
                  size={14}
                  className={`${styles.mobileOrderChevron}${mobilePaySheetOpen ? ` ${styles.mobileOrderChevronOpen}` : ""}`}
                  aria-hidden="true"
                />
              </span>
              <strong className={styles.mobileOrderPrice}>
                {formatPrice(detail.total_amount)}
              </strong>
              <span className={styles.mobileOrderSub}>
                {getPaymentStatusLabel(
                  detail.payment_status,
                  detail.payment_method,
                )}{" "}
                · {mobilePaySheetOpen ? "Thu gọn" : "Xem chi tiết"}
              </span>
            </button>

            {detail.order_status === "completed" ||
            detail.order_status === "cancelled" ? (
              <button
                type="button"
                className={styles.mobileOrderCta}
                onClick={() => void handleBuyAgain()}
                disabled={reordering}
              >
                <RotateCcw size={15} aria-hidden="true" />
                <span>{reordering ? "Đang thêm..." : "Mua lại"}</span>
              </button>
            ) : canCancel ? (
              <button
                type="button"
                className={styles.mobileOrderDangerCta}
                disabled={saving}
                onClick={() => setCancelPromptOpen(true)}
              >
                <span>Hủy đơn</span>
              </button>
            ) : (
              <Link
                href={commerceHref(`/complaints?orderId=${encodeURIComponent(detail.order_id)}`, storeId, "orders")}
                className={styles.mobileOrderSecondaryCta}
              >
                <AlertCircle size={15} aria-hidden="true" />
                <span>Khiếu nại</span>
              </Link>
            )}
          </div>
        ) : null}

        <ConfirmationDialog
          open={cancelPromptOpen}
          title="Xác nhận hủy đơn hàng"
          message={
            detail
              ? `Bạn có chắc muốn hủy đơn #${detail.order_id.slice(0, 8).toUpperCase()}? Thanh toán của đơn sẽ chuyển sang trạng thái đã hủy.`
              : ""
          }
          confirmLabel="Hủy đơn"
          cancelLabel="Giữ lại"
          confirmTone="danger"
          busy={saving}
          onCancel={() => {
            if (!saving) setCancelPromptOpen(false);
          }}
          onConfirm={() => void handleCancelOrder()}
        />

        <NavigationBar />
      </div>
    </div>
  );
}
