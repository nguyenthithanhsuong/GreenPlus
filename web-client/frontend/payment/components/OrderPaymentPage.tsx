"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Banknote, CheckCircle2, Info, ShieldCheck } from "lucide-react";
import { useAuthStore } from "@/lib/stores/authStore";
import { useCurrentStore } from "../../stores/useCurrentStore";
import { commerceHref } from "@/lib/stores/commerce-selection";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import {
  SCREEN_BACKGROUND_GRADIENT,
  SCREEN_CONTENT_PADDING_X,
  SCREEN_MAX_WIDTH_PX,
  SCREEN_SIDE_PADDING_PX,
} from "../../shared/screen.styles";
import CommerceStorePicker from "../../stores/CommerceStorePicker";

type OrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "delivering"
  | "completed"
  | "cancelled";
type PaymentStatus = "pending" | "paid" | "failed" | "cancelled" | "unknown";
type PaymentMethod = "cod" | "momo" | "vnpay" | "bank_transfer" | "unknown";

type OrderDetailResponse = {
  order_id: string;
  order_status: OrderStatus;
  payment_status: PaymentStatus;
  payment_method: PaymentMethod;
  total_amount: number;
};

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100dvh",
    background: SCREEN_BACKGROUND_GRADIENT,
    padding: `0 ${SCREEN_SIDE_PADDING_PX}`,
  },
  container: {
    width: "100%",
    maxWidth: SCREEN_MAX_WIDTH_PX,
    minHeight: "100dvh",
    margin: "0 auto",
    background: "var(--gp-canvas)",
    color: "var(--gp-on-surface)",
    display: "flex",
    flexDirection: "column",
    fontFamily: "var(--gp-font-sans)",
  },
  body: {
    flex: 1,
    width: "100%",
    maxWidth: "700px",
    marginInline: "auto",
    padding: `22px ${SCREEN_CONTENT_PADDING_X} 124px`,
    display: "flex",
    flexDirection: "column",
    gap: "16px",
  },
  card: {
    borderRadius: "20px",
    background: "var(--gp-surface)",
    border: "1px solid var(--gp-outline)",
    padding: "20px",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  title: {
    margin: 0,
    fontSize: "17px",
    lineHeight: "24px",
    fontWeight: 800,
    color: "var(--gp-on-surface)",
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
  },
  row: {
    margin: 0,
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
    fontSize: "14px",
    lineHeight: "20px",
    color: "var(--gp-muted-text)",
  },
  rowValue: {
    fontWeight: 650,
    color: "var(--gp-on-surface)",
  },
  total: {
    margin: 0,
    display: "flex",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: "12px",
    fontSize: "16px",
    lineHeight: "26px",
    fontWeight: 800,
    color: "var(--gp-on-surface)",
    borderTop: "1px solid var(--gp-outline)",
    paddingTop: "12px",
  },
  totalValue: {
    fontSize: "21px",
    fontWeight: 850,
    color: "var(--gp-accent-text)",
    fontVariantNumeric: "tabular-nums",
  },
  badgePending: {
    color: "var(--gp-warning, #b45309)",
    background: "var(--gp-warning-soft, #fffbeb)",
    borderRadius: "999px",
    padding: "4px 11px",
    fontSize: "12px",
    fontWeight: 700,
  },
  badgePaid: {
    color: "var(--gp-accent-text)",
    background: "var(--gp-accent-soft)",
    borderRadius: "999px",
    padding: "4px 11px",
    fontSize: "12px",
    fontWeight: 700,
  },
  badgeCancelled: {
    color: "var(--gp-muted-text)",
    background: "var(--gp-surface-muted)",
    border: "1px solid var(--gp-outline)",
    borderRadius: "999px",
    padding: "4px 11px",
    fontSize: "12px",
    fontWeight: 700,
  },
  noticeBox: {
    borderRadius: "16px",
    border: "1px solid color-mix(in srgb, var(--gp-accent-ring) 45%, var(--gp-outline))",
    background: "var(--gp-accent-soft)",
    padding: "14px 16px",
    display: "flex",
    gap: "12px",
    alignItems: "flex-start",
  },
  noticeTitle: {
    margin: 0,
    fontSize: "14px",
    fontWeight: 750,
    color: "var(--gp-accent-text)",
  },
  noticeDesc: {
    margin: "4px 0 0",
    fontSize: "13px",
    lineHeight: "1.55",
    color: "var(--gp-muted-text)",
  },
  infoText: {
    margin: 0,
    textAlign: "center",
    color: "var(--gp-muted-text)",
    fontSize: "14px",
    lineHeight: "20px",
    padding: "20px 0",
  },
  errorText: {
    margin: 0,
    padding: "12px 14px",
    borderRadius: "12px",
    border: "1px solid var(--gp-danger)",
    background: "var(--gp-danger-soft)",
    color: "var(--gp-danger)",
    fontSize: "13.5px",
    fontWeight: 600,
  },
  primaryLink: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    minHeight: "48px",
    borderRadius: "12px",
    background: "var(--gp-primary)",
    color: "var(--gp-on-primary)",
    fontSize: "15px",
    fontWeight: 750,
    textDecoration: "none",
  },
};

function formatPrice(value: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(Math.round(value))}đ`;
}

function getMethodLabel(method: PaymentMethod): string {
  if (method === "cod") return "Thanh toán khi nhận hàng (COD)";
  if (method === "momo") return "Ví MoMo";
  if (method === "vnpay") return "VNPay";
  if (method === "bank_transfer") return "Chuyển khoản ngân hàng";
  return "Thanh toán khi nhận hàng";
}

export default function OrderPaymentPage() {
  const router = useRouter();
  const params = useParams<{ orderId: string }>();
  const initialized = useAuthStore((state) => state.initialized);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const { storeId, storeFetch, loading: selectionLoading } = useCurrentStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<OrderDetailResponse | null>(null);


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
          throw new Error(msg || "Không thể tải thông tin thanh toán.");
        }
        if (!controller.signal.aborted) {
          setDetail(data as OrderDetailResponse);
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        if (!controller.signal.aborted) {
          setDetail(null);
          setError(
            err instanceof Error
              ? err.message
              : "Không thể tải thông tin thanh toán.",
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
  }, [initialized, isAuthenticated, params?.orderId, router, user?.user_id, storeId, storeFetch]);

  const paymentStatusLabel = useMemo(() => {
    if (!detail) return "Đang cập nhật";
    if (detail.payment_status === "paid") return "Đã thanh toán";
    if (detail.payment_status === "cancelled") return "Đã hủy thanh toán";
    if (detail.payment_status === "failed") return "Thanh toán chưa thành công";
    return detail.payment_method === "cod"
      ? "Thanh toán khi nhận hàng"
      : "Chờ xác nhận";
  }, [detail]);

  const detailHref = detail
    ? commerceHref(`/orders/${encodeURIComponent(detail.order_id)}`, storeId, "orders")
    : "/orders";

  return (
    <div style={styles.page}>
      <div style={styles.container}>
        <StorefrontPageHeader
          title="Thông tin thanh toán"
          description="Trạng thái thanh toán được xác thực tự động theo đơn hàng của bạn."
          backHref={detailHref}
          backLabel="Quay lại chi tiết đơn hàng"
        />

        <CommerceStorePicker />

        <main style={styles.body}>
          {loading || selectionLoading ? (
            <p style={styles.infoText} role="status">
              Đang tải thông tin thanh toán...
            </p>
          ) : error ? (
            <p style={styles.errorText} role="alert">
              {error}
            </p>
          ) : detail ? (
            <>
              <section style={styles.card}>
                <p style={styles.title}>
                  <Banknote size={18} aria-hidden="true" />
                  <span>Đơn #{detail.order_id.slice(0, 8).toUpperCase()}</span>
                </p>

                <p style={styles.row}>
                  <span>Phương thức</span>
                  <span style={styles.rowValue}>
                    {getMethodLabel(detail.payment_method)}
                  </span>
                </p>

                <p style={styles.row}>
                  <span>Trạng thái</span>
                  <span
                    style={
                      detail.payment_status === "paid"
                        ? styles.badgePaid
                        : detail.payment_status === "cancelled"
                          ? styles.badgeCancelled
                          : styles.badgePending
                    }
                  >
                    {paymentStatusLabel}
                  </span>
                </p>

                <p style={styles.total}>
                  <span>Tổng thanh toán</span>
                  <span style={styles.totalValue}>
                    {formatPrice(detail.total_amount)}
                  </span>
                </p>
              </section>

              <section style={styles.noticeBox}>
                {detail.payment_status === "paid" ? (
                  <CheckCircle2
                    size={20}
                    style={{ color: "var(--gp-accent-text)", flexShrink: 0, marginTop: 2 }}
                    aria-hidden="true"
                  />
                ) : detail.payment_method === "cod" ? (
                  <ShieldCheck
                    size={20}
                    style={{ color: "var(--gp-accent-text)", flexShrink: 0, marginTop: 2 }}
                    aria-hidden="true"
                  />
                ) : (
                  <Info
                    size={20}
                    style={{ color: "var(--gp-accent-text)", flexShrink: 0, marginTop: 2 }}
                    aria-hidden="true"
                  />
                )}
                <div>
                  <p style={styles.noticeTitle}>
                    {detail.payment_status === "paid"
                      ? "Đơn hàng đã hoàn tất thanh toán"
                      : detail.order_status === "cancelled"
                        ? "Đơn hàng đã hủy — không phát sinh thu phí"
                        : detail.payment_method === "cod"
                          ? "Không cần thanh toán trước"
                          : "Xác nhận thanh toán tự động"}
                  </p>
                  <p style={styles.noticeDesc}>
                    {detail.payment_status === "paid"
                      ? "Giao dịch thanh toán cho đơn hàng này đã được cửa hàng xác nhận thành công."
                      : detail.order_status === "cancelled"
                        ? "Đơn hàng đã bị hủy nên yêu cầu thanh toán đi kèm cũng đã đóng."
                        : detail.payment_method === "cod"
                          ? "Bạn chỉ cần kiểm tra sản phẩm và thanh toán tiền mặt trực tiếp cho nhân viên giao hàng khi nhận đơn. Hệ thống sẽ tự cập nhật trạng thái ngay sau khi thu hộ."
                          : "Để đảm bảo an toàn giao dịch, trạng thái thanh toán chỉ được cập nhật tự động bởi hệ thống đối soát của cửa hàng hoặc cổng thanh toán."}
                  </p>
                </div>
              </section>

              <Link href={detailHref} style={styles.primaryLink}>
                Quay lại chi tiết đơn hàng
              </Link>
            </>
          ) : null}
        </main>
      </div>
    </div>
  );
}
