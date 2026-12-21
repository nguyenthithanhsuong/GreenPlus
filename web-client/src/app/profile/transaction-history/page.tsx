"use client";

import { storeFetch } from "@/lib/stores/store-fetch";
import {
  useSelectedStoreId,
  useResetOnStoreChange,
} from "@/lib/stores/use-selected-store";
import CommerceStorePicker from "../../../../frontend/stores/CommerceStorePicker";

import typography from "../../../../frontend/profile/components/CustomerProfileUtilities.module.css";
import StorefrontPageHeader from "../../../../frontend/shared/components/StorefrontPageHeader";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import NavigationBar from "../../../../frontend/dashboard/components/NavigationBar";
import { useAuthStore } from "@/lib/stores/authStore";
import {
  SCREEN_BACKGROUND_GRADIENT,
  SCREEN_CONTENT_PADDING_X,
  SCREEN_MAX_WIDTH_PX,
  SCREEN_SIDE_PADDING_PX,
} from "../../../../frontend/shared/screen.styles";

type PaymentStatus = "pending" | "paid" | "failed" | "cancelled" | "unknown";
type PaymentMethod = "cod" | "momo" | "vnpay" | "bank_transfer" | "unknown";
type OrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "delivering"
  | "completed"
  | "cancelled";

type PaymentHistoryItem = {
  payment_id: string;
  order_id: string;
  order_date: string;
  order_status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  amount: number;
  transaction_id: string | null;
  payment_date: string | null;
};

type PaymentHistoryResponse = {
  items: PaymentHistoryItem[];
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
    background: "var(--gp-canvas)",
    color: "var(--gp-on-surface)",
    margin: "0 auto",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    fontFamily: "var(--gp-font-sans)",
  },
  mainContent: {
    flex: 1,
    padding: `20px ${SCREEN_CONTENT_PADDING_X} 120px`,
    display: "flex",
    flexDirection: "column",
    gap: "20px",
  },
  summaryGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
    gap: "14px",
  },
  summaryCard: {
    borderRadius: "var(--gp-radius-card)",
    background: "var(--gp-surface)",
    border: "1px solid var(--gp-outline)",
    padding: "16px 18px",
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  },
  summaryLabel: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-12-5)",
    lineHeight: "18px",
    fontWeight: "var(--gp-customer-type-weight-600)",
    color: "var(--gp-muted-text)",
  },
  summaryValue: {
    margin: 0,
    fontSize: "var(--gp-customer-type-transactions-count-size)",
    lineHeight: "30px",
    fontWeight: "var(--gp-customer-type-transactions-count-weight)",
    color: "var(--gp-on-surface)",
    fontVariantNumeric: "tabular-nums",
  },
  card: {
    borderRadius: "var(--gp-radius-card)",
    background: "var(--gp-surface)",
    border: "1px solid var(--gp-outline)",
    padding: "20px",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
  },
  sectionHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    flexWrap: "wrap",
  },
  sectionTitle: {
    margin: 0,
    fontSize: "var(--gp-customer-type-account-section-size)",
    lineHeight: "22px",
    fontWeight: "var(--gp-customer-type-heading-weight)",
    color: "var(--gp-on-surface)",
  },
  helperText: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-13)",
    lineHeight: "18px",
    color: "var(--gp-muted-text)",
  },
  emptyState: {
    borderRadius: "14px",
    border: "1px dashed var(--gp-outline)",
    background: "var(--gp-surface-muted)",
    padding: "28px 18px",
    textAlign: "center",
    color: "var(--gp-muted-text)",
    fontSize: "var(--gp-customer-type-size-13-5)",
    lineHeight: "20px",
  },
  tabRow: {
    display: "flex",
    gap: "8px",
    flexWrap: "wrap",
  },
  tabButton: {
    minWidth: "120px",
    height: "40px",
    padding: "0 16px",
    borderRadius: "999px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "var(--gp-outline)",
    background: "var(--gp-surface-muted)",
    color: "var(--gp-muted-text)",
    fontSize: "var(--gp-customer-type-size-13)",
    fontWeight: "var(--gp-customer-type-weight-600)",
    cursor: "pointer",
  },
  tabButtonActive: {
    borderColor: "var(--gp-accent-ring, var(--gp-primary))",
    background: "var(--gp-accent-soft)",
    color: "var(--gp-accent-text)",
    fontWeight: "var(--gp-customer-type-weight-700)",
  },
  list: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
    gap: "14px",
  },
  item: {
    borderRadius: "14px",
    border: "1px solid var(--gp-outline)",
    background: "var(--gp-surface-muted)",
    padding: "16px",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    cursor: "pointer",
  },
  itemTop: {
    display: "flex",
    justifyContent: "space-between",
    gap: "10px",
    alignItems: "flex-start",
  },
  orderText: {
    margin: 0,
    fontSize: "var(--gp-customer-type-transactions-order-size)",
    lineHeight: "20px",
    fontWeight: "var(--gp-customer-type-weight-700)",
    color: "var(--gp-on-surface)",
  },
  itemMeta: {
    margin: "2px 0 0",
    fontSize: "var(--gp-customer-type-size-12)",
    lineHeight: "16px",
    color: "var(--gp-muted-text)",
  },
  amount: {
    margin: "0 0 4px",
    fontSize: "var(--gp-customer-type-transactions-amount-size)",
    lineHeight: "20px",
    fontWeight: "var(--gp-customer-type-price-weight)",
    color: "var(--gp-accent-text, var(--gp-primary))",
    textAlign: "right",
  },
  badge: {
    borderRadius: "999px",
    padding: "4px 10px",
    fontSize: "var(--gp-customer-type-size-11)",
    lineHeight: "16px",
    fontWeight: "var(--gp-customer-type-label-weight)",
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
  },
  badgeRow: {
    display: "flex",
    gap: "8px",
    flexWrap: "wrap",
    alignItems: "center",
  },
  detailGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: "8px 12px",
    paddingTop: "10px",
    borderTop: "1px solid var(--gp-outline)",
  },
  detailLabel: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-11)",
    lineHeight: "16px",
    color: "var(--gp-muted-text)",
  },
  detailValue: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-13)",
    lineHeight: "18px",
    color: "var(--gp-on-surface)",
    fontWeight: "var(--gp-customer-type-weight-600)",
    wordBreak: "break-word",
  },
  linkBtn: {
    marginTop: "auto",
    height: "40px",
    borderRadius: "10px",
    border: "none",
    background: "var(--gp-primary)",
    color: "var(--gp-on-primary)",
    fontSize: "var(--gp-customer-type-size-13)",
    fontWeight: "var(--gp-customer-type-button-weight)",
    cursor: "pointer",
  },
  errorText: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-13)",
    lineHeight: "18px",
    color: "var(--gp-danger, #dc2626)",
    textAlign: "center",
  },
  loadingText: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-13)",
    lineHeight: "18px",
    color: "var(--gp-muted-text)",
    textAlign: "center",
    padding: "20px 0",
  },
};

function formatPrice(value: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(value)}đ`;
}

function formatDateTime(value: string | null): string {
  if (!value) {
    return "-";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function getPaymentLabel(method: PaymentMethod): string {
  if (method === "cod") return "COD";
  if (method === "momo") return "MoMo";
  if (method === "vnpay") return "VNPay";
  if (method === "bank_transfer") return "Chuyển khoản";
  return "Không rõ";
}

function getStatusLabel(status: PaymentStatus): string {
  if (status === "paid") return "Đã thanh toán";
  if (status === "pending") return "Chờ thanh toán";
  if (status === "failed") return "Thanh toán lỗi";
  if (status === "cancelled") return "Đã hủy";
  return "Không xác định";
}

function getStatusStyle(status: PaymentStatus): React.CSSProperties {
  if (status === "paid")
    return { color: "#059669", background: "rgba(16, 185, 129, 0.16)" };
  if (status === "pending")
    return { color: "#d97706", background: "rgba(245, 158, 11, 0.16)" };
  if (status === "failed")
    return { color: "#dc2626", background: "rgba(239, 68, 68, 0.14)" };
  if (status === "cancelled")
    return { color: "var(--gp-muted-text)", background: "var(--gp-surface)" };
  return { color: "var(--gp-muted-text)", background: "var(--gp-surface)" };
}

function getOrderStatusLabel(status: OrderStatus): string {
  if (status === "completed") return "Hoàn thành";
  if (status === "delivering") return "Đang giao";
  if (status === "preparing") return "Đang chuẩn bị";
  if (status === "confirmed") return "Đã xác nhận";
  if (status === "cancelled") return "Đã hủy";
  return "Chờ xác nhận";
}

export default function TransactionHistoryPage() {
  const router = useRouter();
  const initialized = useAuthStore((state) => state.initialized);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const storeId = useSelectedStoreId();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<PaymentHistoryItem[]>([]);
  const [expandedPaymentId, setExpandedPaymentId] = useState<string | null>(
    null,
  );
  const [activeStatusTab, setActiveStatusTab] =
    useState<PaymentStatus>("pending");

  useResetOnStoreChange(() => {
    setItems([]);
    setLoading(false);
    setError(null);
  });

  useEffect(() => {
    if (!initialized) {
      return;
    }

    if (!isAuthenticated || !user?.user_id) {
      router.replace("/login");
      return;
    }

    if (!storeId) return;
    const controller = new AbortController();

    const loadPayments = async () => {
      setLoading(true);
      setError(null);

      try {
        const response = await storeFetch(
          `/api/payments?userId=${encodeURIComponent(user.user_id)}`,
          {
            signal: controller.signal,
          },
        );
        const data = (await response.json()) as
          PaymentHistoryResponse | { error?: string };

        if (!response.ok) {
          const msg =
            typeof data === "object" && data && "error" in data
              ? String(data.error ?? "")
              : "";
          throw new Error(msg || "Không thể tải lịch sử thanh toán.");
        }

        setItems((data as PaymentHistoryResponse).items ?? []);
      } catch (requestError) {
        if ((requestError as Error).name === "AbortError") {
          return;
        }

        setItems([]);
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Không thể tải lịch sử thanh toán.",
        );
      } finally {
        setLoading(false);
      }
    };

    void loadPayments();

    return () => {
      controller.abort();
    };
  }, [initialized, isAuthenticated, router, user?.user_id, storeId]);

  const summary = useMemo(() => {
    const paid = items.filter((item) => item.payment_status === "paid").length;
    const pending = items.filter(
      (item) => item.payment_status === "pending",
    ).length;
    const failed = items.filter(
      (item) => item.payment_status === "failed",
    ).length;

    return {
      total: items.length,
      paid,
      pending,
      failed,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => item.payment_status === activeStatusTab);
  }, [activeStatusTab, items]);

  const firstPaymentDate = items[0]?.payment_date ?? null;

  return (
    <div className={typography.page} style={styles.page}>
      <div style={styles.container}>
        <StorefrontPageHeader
          title="Lịch sử giao dịch"
          description={
            user?.name
              ? `Các giao dịch của ${user.name}.`
              : "Theo dõi các giao dịch thanh toán của tài khoản."
          }
          backHref="/profile"
          backLabel="Quay lại Hồ sơ"
        />

        <CommerceStorePicker />

        <main style={styles.mainContent}>
          <section style={styles.summaryGrid}>
            <div style={styles.summaryCard}>
              <p style={styles.summaryLabel}>Tổng giao dịch</p>
              <p style={styles.summaryValue}>{summary.total}</p>
            </div>
            <div style={styles.summaryCard}>
              <p style={styles.summaryLabel}>Đã thanh toán</p>
              <p style={styles.summaryValue}>{summary.paid}</p>
            </div>
            <div style={styles.summaryCard}>
              <p style={styles.summaryLabel}>Chờ xử lý</p>
              <p style={styles.summaryValue}>{summary.pending}</p>
            </div>
            <div style={styles.summaryCard}>
              <p style={styles.summaryLabel}>Lỗi / thất bại</p>
              <p style={styles.summaryValue}>{summary.failed}</p>
            </div>
          </section>

          <section style={styles.card}>
            <div style={styles.sectionHeader}>
              <h2 style={styles.sectionTitle}>Danh sách thanh toán</h2>
              {firstPaymentDate ? (
                <p style={styles.helperText}>
                  Gần nhất: {formatDateTime(firstPaymentDate)}
                </p>
              ) : null}
            </div>

            <div style={styles.tabRow}>
              {(
                [
                  { key: "pending", label: "Chờ thanh toán" },
                  { key: "paid", label: "Đã thanh toán" },
                  { key: "failed", label: "Thanh toán lỗi" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  style={{
                    ...styles.tabButton,
                    ...(activeStatusTab === tab.key
                      ? styles.tabButtonActive
                      : {}),
                  }}
                  onClick={() => {
                    setActiveStatusTab(tab.key);
                    setExpandedPaymentId(null);
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {loading ? (
              <p style={styles.loadingText}>Đang tải lịch sử thanh toán...</p>
            ) : null}
            {!loading && error ? <p style={styles.errorText}>{error}</p> : null}
            {!loading && !error && items.length === 0 ? (
              <div style={styles.emptyState}>
                Bạn chưa có giao dịch thanh toán nào.
              </div>
            ) : null}

            {!loading && !error && items.length > 0 ? (
              <div style={styles.list}>
                {filteredItems.length > 0 ? (
                  filteredItems.map((item) => {
                    const isExpanded = expandedPaymentId === item.payment_id;
                    return (
                      <article
                        key={item.payment_id}
                        style={styles.item}
                        onClick={() =>
                          setExpandedPaymentId(
                            isExpanded ? null : item.payment_id,
                          )
                        }
                      >
                        <div style={styles.itemTop}>
                          <div>
                            <p style={styles.orderText}>
                              #{item.order_id.slice(0, 8).toUpperCase()}
                            </p>
                            <p style={styles.itemMeta}>
                              Thanh toán lúc{" "}
                              {formatDateTime(
                                item.payment_date ?? item.order_date,
                              )}
                            </p>
                          </div>
                          <div style={{ textAlign: "right" }}>
                            <p style={styles.amount}>
                              {formatPrice(item.amount)}
                            </p>
                            <span
                              style={{
                                ...styles.badge,
                                ...getStatusStyle(item.payment_status),
                              }}
                            >
                              {getStatusLabel(item.payment_status)}
                            </span>
                          </div>
                        </div>

                        <div style={styles.badgeRow}>
                          <span
                            style={{
                              ...styles.badge,
                              background: "var(--gp-accent-soft)",
                              color: "var(--gp-accent-text)",
                            }}
                          >
                            {getPaymentLabel(item.payment_method)}
                          </span>
                          <span
                            style={{
                              ...styles.badge,
                              background: "var(--gp-surface)",
                              color: "var(--gp-muted-text)",
                              border: "1px solid var(--gp-outline)",
                            }}
                          >
                            Đơn: {getOrderStatusLabel(item.order_status)}
                          </span>
                        </div>

                        {isExpanded ? (
                          <div style={styles.detailGrid}>
                            <div>
                              <p style={styles.detailLabel}>Mã giao dịch</p>
                              <p style={styles.detailValue}>
                                {item.transaction_id ?? "-"}
                              </p>
                            </div>
                            <div>
                              <p style={styles.detailLabel}>Ngày thanh toán</p>
                              <p style={styles.detailValue}>
                                {formatDateTime(item.payment_date)}
                              </p>
                            </div>
                            <div>
                              <p style={styles.detailLabel}>Mã đơn hàng</p>
                              <p style={styles.detailValue}>
                                #{item.order_id.slice(0, 8).toUpperCase()}
                              </p>
                            </div>
                            <div>
                              <p style={styles.detailLabel}>Trạng thái đơn</p>
                              <p style={styles.detailValue}>
                                {getOrderStatusLabel(item.order_status)}
                              </p>
                            </div>
                          </div>
                        ) : null}

                        <button
                          type="button"
                          style={styles.linkBtn}
                          onClick={(event) => {
                            event.stopPropagation();
                            router.push(
                              `/orders/${encodeURIComponent(item.order_id)}`,
                            );
                          }}
                        >
                          Xem đơn hàng
                        </button>
                      </article>
                    );
                  })
                ) : (
                  <div style={styles.emptyState}>
                    Không có giao dịch nào ở trạng thái này.
                  </div>
                )}
              </div>
            ) : null}
          </section>
        </main>

        <NavigationBar />
      </div>
    </div>
  );
}
