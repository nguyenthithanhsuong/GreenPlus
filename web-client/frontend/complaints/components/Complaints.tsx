"use client";

import { useCurrentStore } from "../../stores/useCurrentStore";
import { commerceHref } from "@/lib/stores/commerce-selection";
import CommerceStorePicker from "../../stores/CommerceStorePicker";
import typography from "../../profile/components/CustomerProfileUtilities.module.css";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import NavigationBar from "../../dashboard/components/NavigationBar";
import { useAuthStore } from "@/lib/stores/authStore";
import {
  SCREEN_BACKGROUND_GRADIENT,
  SCREEN_CONTENT_PADDING_X,
  SCREEN_MAX_WIDTH_PX,
  SCREEN_SIDE_PADDING_PX,
} from "../../shared/screen.styles";

type ComplaintType =
  | "quality"
  | "damaged"
  | "missing_items"
  | "wrong_item"
  | "late_delivery"
  | "other";
type OrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "delivering"
  | "completed"
  | "cancelled";

type OrderItem = {
  order_id: string;
  order_date: string;
  status: OrderStatus;
  status_label: string;
  total_amount: number;
};

type OrdersResponse = {
  items: OrderItem[];
};

type ComplaintResponse = {
  complaintId: string;
  userId: string;
  orderId: string;
  type: ComplaintType;
  description: string;
  status: "pending" | "resolved" | "rejected";
  createdAt: string;
  resolvedAt?: string | null;
  rejectReason?: string | null;
};

const COMPLAINT_OPTIONS: Array<{ value: ComplaintType; label: string }> = [
  { value: "quality", label: "Chất lượng sản phẩm" },
  { value: "damaged", label: "Sản phẩm bị hư hỏng" },
  { value: "missing_items", label: "Thiếu sản phẩm" },
  { value: "wrong_item", label: "Giao sai sản phẩm" },
  { value: "late_delivery", label: "Giao hàng trễ" },
  { value: "other", label: "Vấn đề khác" },
];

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
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
    gap: "20px",
    alignItems: "start",
  },
  card: {
    borderRadius: "var(--gp-radius-card)",
    background: "var(--gp-surface)",
    border: "1px solid var(--gp-outline)",
    padding: "20px",
    display: "flex",
    flexDirection: "column",
    gap: "14px",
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
    lineHeight: "19px",
    color: "var(--gp-muted-text)",
  },
  label: {
    margin: "0 0 6px",
    fontSize: "var(--gp-customer-type-size-13)",
    lineHeight: "18px",
    color: "var(--gp-on-surface)",
    fontWeight: "var(--gp-customer-type-weight-600)",
  },
  select: {
    width: "100%",
    minHeight: "44px",
    borderRadius: "12px",
    border: "1px solid var(--gp-outline)",
    padding: "0 12px",
    fontSize: "var(--gp-customer-type-size-14)",
    color: "var(--gp-on-surface)",
    background: "var(--gp-surface-muted)",
  },
  textarea: {
    width: "100%",
    minHeight: "136px",
    borderRadius: "12px",
    border: "1px solid var(--gp-outline)",
    padding: "12px 14px",
    fontSize: "var(--gp-customer-type-size-14)",
    color: "var(--gp-on-surface)",
    background: "var(--gp-surface-muted)",
    resize: "vertical" as const,
    boxSizing: "border-box",
    fontFamily: "inherit",
  },
  submitBtn: {
    minHeight: "44px",
    borderRadius: "12px",
    border: "none",
    background: "var(--gp-primary)",
    color: "var(--gp-on-primary)",
    fontSize: "var(--gp-customer-type-size-14)",
    lineHeight: "20px",
    fontWeight: "var(--gp-customer-type-button-weight)",
    cursor: "pointer",
    padding: "0 18px",
  },
  secondaryBtn: {
    minHeight: "34px",
    borderRadius: "10px",
    border: "1px solid var(--gp-outline)",
    background: "var(--gp-surface)",
    color: "var(--gp-on-surface)",
    fontSize: "var(--gp-customer-type-size-12-5)",
    fontWeight: "var(--gp-customer-type-weight-600)",
    cursor: "pointer",
    padding: "0 12px",
  },
  errorText: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-13)",
    lineHeight: "18px",
    fontWeight: "var(--gp-customer-type-weight-600)",
    color: "var(--gp-danger, #dc2626)",
  },
  successText: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-13)",
    lineHeight: "18px",
    fontWeight: "var(--gp-customer-type-weight-600)",
    color: "var(--gp-accent-text, #059669)",
  },
  orderMeta: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-12-5)",
    lineHeight: "18px",
    color: "var(--gp-muted-text)",
  },
  complaintItem: {
    border: "1px solid var(--gp-outline)",
    background: "var(--gp-surface-muted)",
    borderRadius: "14px",
    padding: "14px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  emptyState: {
    borderRadius: "14px",
    border: "1px dashed var(--gp-outline)",
    background: "var(--gp-surface-muted)",
    padding: "28px 16px",
    textAlign: "center",
    color: "var(--gp-muted-text)",
    fontSize: "var(--gp-customer-type-size-13-5)",
  },
};

function formatPrice(value: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(value)}đ`;
}

function toStatus(value: string): OrderStatus {
  if (
    [
      "pending",
      "confirmed",
      "preparing",
      "delivering",
      "completed",
      "cancelled",
    ].includes(value)
  ) {
    return value as OrderStatus;
  }
  return "pending";
}

function getComplaintStatusLabel(status: ComplaintResponse["status"]) {
  if (status === "pending") return "Đang chờ";
  if (status === "resolved") return "Đã xử lý";
  return "Từ chối";
}

export default function Complaints() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromProfile = pathname.startsWith("/profile");
  const initialized = useAuthStore((state) => state.initialized);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const { storeId, storeFetch, scope } = useCurrentStore();

  const [loadingOrders, setLoadingOrders] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [orderId, setOrderId] = useState("");
  const [type, setType] = useState<ComplaintType>("quality");
  const [description, setDescription] = useState("");
  const [loadingComplaints, setLoadingComplaints] = useState(true);
  const [complaints, setComplaints] = useState<ComplaintResponse[]>([]);
  const [selectedComplaintId, setSelectedComplaintId] = useState<string | null>(
    null,
  );
  const [createOpen, setCreateOpen] = useState<boolean>(true);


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

    const loadOrders = async () => {
      setOrders([]);
      setOrderId("");
      setLoadingOrders(true);
      setError(null);

      try {
        const response = await storeFetch(
          `/api/orders?userId=${encodeURIComponent(user.user_id)}`,
          {
            signal: controller.signal,
          },
        );
        const data = (await response.json()) as
          OrdersResponse | { error?: string };

        if (!response.ok) {
          const msg =
            typeof data === "object" && data && "error" in data
              ? String(data.error ?? "")
              : "";
          throw new Error(msg || "Không thể tải danh sách đơn hàng.");
        }

        const nextOrders = ((data as OrdersResponse).items ?? []).map(
          (item) => ({
            ...item,
            status: toStatus(item.status),
          }),
        );

        setOrders(nextOrders);

        const preferredOrderId = (searchParams.get("orderId") ?? "").trim();
        if (
          preferredOrderId &&
          nextOrders.some((item) => item.order_id === preferredOrderId)
        ) {
          setOrderId(preferredOrderId);
        } else if (nextOrders.length > 0) {
          setOrderId(nextOrders[0].order_id);
        } else {
          setOrderId("");
        }
      } catch (requestError) {
        if ((requestError as Error).name === "AbortError") {
          return;
        }

        setOrders([]);
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Không thể tải danh sách đơn hàng.",
        );
      } finally {
        setLoadingOrders(false);
      }
    };

    void loadOrders();

    return () => {
      controller.abort();
    };
  }, [
    initialized,
    isAuthenticated,
    router,
    searchParams,
    user?.user_id,
    storeId,
    storeFetch,
  ]);

  useEffect(() => {
    if (!initialized) return;
    if (!isAuthenticated || !user?.user_id || !storeId) return;

    const controller = new AbortController();

    const loadComplaints = async () => {
      setLoadingComplaints(true);
      setComplaints([]);
      try {
        const resp = await storeFetch(
          `/api/complaints?userId=${encodeURIComponent(user.user_id)}`,
          { signal: controller.signal },
        );
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(
            String(
              (data && data.error) || "Không thể tải danh sách khiếu nại.",
            ),
          );
        }

        setComplaints((data.items ?? []) as ComplaintResponse[]);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
      } finally {
        setLoadingComplaints(false);
      }
    };

    void loadComplaints();

    return () => controller.abort();
  }, [initialized, isAuthenticated, user?.user_id, storeId, storeFetch]);

  const selectedOrder = useMemo(
    () => orders.find((item) => item.order_id === orderId) ?? null,
    [orderId, orders],
  );

  const handleSubmit = async () => {
    if (!user?.user_id || !storeId) {
      return;
    }

    const normalizedDescription = description.trim();
    if (!orderId) {
      setError("Vui lòng chọn đơn hàng cần khiếu nại.");
      return;
    }

    if (normalizedDescription.length < 10) {
      setError("Mô tả khiếu nại cần ít nhất 10 ký tự.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const response = await storeFetch("/api/complaints", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          userId: user.user_id,
          orderId,
          type,
          description: normalizedDescription,
        }),
      });

      const data = (await response.json()) as
        ComplaintResponse | { error?: string };
      if (!response.ok) {
        throw new Error(
          String(
            (data as { error?: string }).error ?? "Không thể gửi khiếu nại.",
          ),
        );
      }

      const payload = data as ComplaintResponse;
      setSuccess(
        `Đã tạo khiếu nại #${payload.complaintId.slice(0, 8).toUpperCase()} (${payload.status}).`,
      );
      setDescription("");
      try {
        const resp = await storeFetch(
          `/api/complaints?userId=${encodeURIComponent(user.user_id)}`,
        );
        if (resp.ok) {
          const d = await resp.json();
          setComplaints((d.items ?? []) as ComplaintResponse[]);
        }
      } catch {}
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể gửi khiếu nại.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={typography.page} style={styles.page}>
      <div style={styles.container}>
        <StorefrontPageHeader
          title="Phản hồi & Khiếu nại"
          description="Gửi yêu cầu hỗ trợ cho đơn hàng đã nhận và theo dõi tiến độ xử lý."
          backHref={fromProfile ? "/profile" : scope ? commerceHref("/orders", storeId, "orders") : "/orders"}
          backLabel={fromProfile ? "Quay lại Hồ sơ" : "Quay lại Đơn hàng"}
        />

        <CommerceStorePicker />

        <main style={styles.mainContent}>
          <section style={styles.card}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
              }}
            >
              <h2 style={styles.sectionTitle}>Gửi khiếu nại mới</h2>
              <button
                type="button"
                aria-expanded={createOpen}
                onClick={() => setCreateOpen((v) => !v)}
                style={styles.secondaryBtn}
              >
                {createOpen ? "Thu gọn" : "Mở biểu mẫu"}
              </button>
            </div>

            {createOpen ? (
              <>
                <p style={styles.helperText}>
                  Chọn đơn hàng hoàn thành và mô tả chi tiết vấn đề để đội ngũ hỗ trợ xử lý nhanh nhất.
                </p>

                {loadingOrders ? (
                  <p style={styles.helperText}>Đang tải đơn hàng đã giao...</p>
                ) : null}
                {!loadingOrders && orders.length === 0 ? (
                  <p style={styles.helperText}>
                    Bạn chưa có đơn hàng hoàn thành để gửi khiếu nại.
                  </p>
                ) : null}

                <label>
                  <p style={styles.label}>Đơn hàng</p>
                  <select
                    style={styles.select}
                    value={orderId}
                    onChange={(event) => setOrderId(event.target.value)}
                    disabled={
                      loadingOrders || orders.length === 0 || submitting
                    }
                  >
                    {orders.map((item) => (
                      <option key={item.order_id} value={item.order_id}>
                        #{item.order_id.slice(0, 8).toUpperCase()} -{" "}
                        {formatPrice(item.total_amount)}
                      </option>
                    ))}
                  </select>
                </label>

                {selectedOrder ? (
                  <p style={styles.orderMeta}>
                    Đặt lúc:{" "}
                    {new Date(selectedOrder.order_date).toLocaleDateString("vi-VN")}
                  </p>
                ) : null}

                <label>
                  <p style={styles.label}>Loại khiếu nại</p>
                  <select
                    style={styles.select}
                    value={type}
                    onChange={(event) =>
                      setType(event.target.value as ComplaintType)
                    }
                    disabled={submitting}
                  >
                    {COMPLAINT_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <p style={styles.label}>Mô tả chi tiết</p>
                  <textarea
                    style={styles.textarea}
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="Mô tả vấn đề bạn gặp phải để bộ phận chăm sóc khách hàng hỗ trợ nhanh hơn..."
                    disabled={submitting}
                  />
                </label>

                {error ? <p style={styles.errorText}>{error}</p> : null}
                {success ? <p style={styles.successText}>{success}</p> : null}

                <button
                  type="button"
                  style={{
                    ...styles.submitBtn,
                    ...(submitting || loadingOrders || orders.length === 0
                      ? { opacity: 0.55, cursor: "not-allowed" }
                      : {}),
                  }}
                  onClick={() => void handleSubmit()}
                  disabled={submitting || loadingOrders || orders.length === 0}
                >
                  {submitting ? "Đang gửi..." : "Gửi khiếu nại"}
                </button>
              </>
            ) : (
              <p style={styles.helperText}>
                Nhấn &ldquo;Mở biểu mẫu&rdquo; khi bạn cần gửi yêu cầu hỗ trợ mới.
              </p>
            )}
          </section>

          <section style={styles.card}>
            <h2 style={styles.sectionTitle}>Khiếu nại của bạn</h2>
            {loadingComplaints ? (
              <p style={styles.helperText}>Đang tải danh sách khiếu nại...</p>
            ) : complaints.length === 0 ? (
              <div style={styles.emptyState}>
                Bạn chưa gửi khiếu nại nào.
              </div>
            ) : (
              <div
                style={{ display: "flex", flexDirection: "column", gap: "10px" }}
              >
                {complaints.map((c) => (
                  <div key={c.complaintId} style={styles.complaintItem}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        gap: "10px",
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: "var(--gp-customer-type-size-14)", color: "var(--gp-on-surface)" }}>
                          #{c.complaintId.slice(0, 8).toUpperCase()}
                        </strong>
                        <div style={{ fontSize: "var(--gp-customer-type-size-12)", color: "var(--gp-muted-text)", marginTop: "2px" }}>
                          Đơn:{" "}
                          {c.orderId
                            ? `#${c.orderId.slice(0, 8).toUpperCase()}`
                            : "-"}{" "}
                          · {new Date(c.createdAt).toLocaleDateString("vi-VN")}
                        </div>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          gap: "8px",
                          alignItems: "center",
                          flexShrink: 0,
                        }}
                      >
                        <span
                          style={{
                            borderRadius: "999px",
                            padding: "4px 10px",
                            fontSize: "var(--gp-customer-type-size-11)",
                            fontWeight: "var(--gp-customer-type-label-weight)",
                            background:
                              c.status === "pending"
                                ? "rgba(245, 158, 11, 0.16)"
                                : c.status === "resolved"
                                  ? "rgba(16, 185, 129, 0.16)"
                                  : "rgba(239, 68, 68, 0.14)",
                            color:
                              c.status === "pending"
                                ? "#d97706"
                                : c.status === "resolved"
                                  ? "#059669"
                                  : "#dc2626",
                          }}
                        >
                          {getComplaintStatusLabel(c.status)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedComplaintId(
                              selectedComplaintId === c.complaintId
                                ? null
                                : c.complaintId,
                            )
                          }
                          style={styles.secondaryBtn}
                        >
                          {selectedComplaintId === c.complaintId
                            ? "Thu gọn"
                            : "Chi tiết"}
                        </button>
                      </div>
                    </div>

                    {selectedComplaintId === c.complaintId ? (
                      <div
                        style={{
                          paddingTop: "10px",
                          borderTop: "1px solid var(--gp-outline)",
                          fontSize: "var(--gp-customer-type-size-13-5)",
                          lineHeight: "1.55",
                        }}
                      >
                        <p style={{ margin: 0, fontWeight: "var(--gp-customer-type-weight-600)", color: "var(--gp-on-surface)" }}>
                          Loại:{" "}
                          {COMPLAINT_OPTIONS.find(
                            (option) => option.value === c.type,
                          )?.label ?? c.type}
                        </p>
                        <p style={{ margin: "6px 0 0", color: "var(--gp-muted-text)", whiteSpace: "pre-wrap" }}>
                          {c.description}
                        </p>
                        {c.status === "rejected" && c.rejectReason ? (
                          <p style={{ margin: "8px 0 0", color: "var(--gp-danger, #dc2626)", fontWeight: "var(--gp-customer-type-weight-600)" }}>
                            Lý do từ chối: {c.rejectReason}
                          </p>
                        ) : null}
                        {c.resolvedAt ? (
                          <p style={{ margin: "8px 0 0", color: "var(--gp-accent-text, #059669)", fontWeight: "var(--gp-customer-type-weight-600)" }}>
                            Đã xử lý ngày{" "}
                            {new Date(c.resolvedAt).toLocaleDateString("vi-VN")}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>
        </main>

        <NavigationBar />
      </div>
    </div>
  );
}
