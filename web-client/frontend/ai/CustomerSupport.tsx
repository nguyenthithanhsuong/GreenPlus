"use client";

import typography from "./CustomerSupportTypography.module.css";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/lib/stores/authStore";
import { useCurrentStore } from "../stores/useCurrentStore";
import { Headphones, MessageSquare, Send } from "lucide-react";
import NavigationBar from "../dashboard/components/NavigationBar";
import StorefrontPageHeader from "../shared/components/StorefrontPageHeader";
import CustomerReadFeedback from "../shared/components/CustomerReadFeedback";

type Thread = { id: string; order_id: string; status: string };
type Line = {
  id: string;
  sender_role: string;
  body: string;
  created_at: string;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    cache: "no-store",
    credentials: "same-origin",
    ...init,
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error ?? "Không truy cập được hội thoại.");
  }
  return data as T;
}

function formatThreadStatus(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === "open") return "Đang mở";
  if (normalized === "closed" || normalized === "resolved") return "Đã đóng";
  return status;
}

function formatSenderRole(role: string): string {
  const normalized = role.toLowerCase();
  if (normalized === "customer") return "Bạn";
  if (normalized === "staff" || normalized === "employee") return "Nhân viên";
  if (normalized === "manager" || normalized === "admin") return "Cửa hàng";
  return role;
}

export default function CustomerSupport({ initialOrderId = "", returnHref = "" }: { initialOrderId?: string; returnHref?: string }) {
  const { storeId: currentStoreId } = useCurrentStore();
  const storeId = currentStoreId ?? "";
  const userId = useAuthStore((state) => state.isAuthenticated ? state.user?.user_id ?? "" : "");
  const sessionId = useAuthStore((state) => state.session?.session_id ?? "");
  return <CustomerSupportContent key={`${userId}:${sessionId}:${storeId}:${initialOrderId}`} initialOrderId={initialOrderId} returnHref={returnHref} storeId={storeId} userId={userId} sessionId={sessionId} />;
}

function CustomerSupportContent({ initialOrderId, returnHref, storeId, userId, sessionId }: { initialOrderId: string; returnHref: string; storeId: string; userId: string; sessionId: string }) {
  const backHref = returnHref || (initialOrderId ? `/orders/${encodeURIComponent(initialOrderId)}` : "/dashboard");
  const initialized = useAuthStore((state) => state.initialized);
  const [selectedId, setId] = useState("");
  const [order, setOrder] = useState(initialOrderId);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const canRead = Boolean(initialized && userId && sessionId && storeId);
  const scope = [userId, sessionId, storeId];
  const storeQuery = `?storeId=${encodeURIComponent(storeId)}`;
  const threadsQuery = useQuery({
    queryKey: ["customer-support-threads", ...scope],
    enabled: canRead,
    queryFn: async ({ signal }) => {
      const data = await api<{ items: Thread[] }>(`/api/support/threads${storeQuery}`, { signal });
      if (!Array.isArray(data.items)) throw new Error("Không tải được hội thoại.");
      return data.items;
    },
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const items = threadsQuery.data ?? [];
  const id = selectedId || (initialOrderId ? items.find(item => item.order_id === initialOrderId)?.id ?? "" : items[0]?.id ?? "");
  const messagesQuery = useQuery({
    queryKey: ["customer-support-messages", ...scope, id],
    enabled: canRead && Boolean(id),
    queryFn: async ({ signal }) => {
      const data = await api<{ items: Line[] }>(`/api/support/threads/${encodeURIComponent(id)}/messages${storeQuery}`, { signal });
      if (!Array.isArray(data.items)) throw new Error("Không tải được tin nhắn.");
      return data.items;
    },
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 4000,
    retry: false,
  });
  const lines = messagesQuery.data ?? [];

  const act = async (path: string, body: Record<string, string>) => {
    setBusy(true);
    setError("");
    try {
      const data = await api<{ thread?: Thread }>(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, storeId }),
      });
      if (data.thread) {
        setId(data.thread.id);
        setOrder("");
        await threadsQuery.refetch();
      } else {
        setText("");
        await messagesQuery.refetch();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể gửi yêu cầu.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${typography.page} min-h-dvh bg-[var(--gp-canvas)] text-[var(--gp-on-surface)]`}>
      <div className="mx-auto flex min-h-dvh max-w-[var(--gp-shell-max-width)] flex-col">
        <StorefrontPageHeader
          title="Liên lạc cửa hàng"
          description="Trao đổi trực tiếp với cửa hàng về những đơn hàng bạn đã đặt."
          backHref={backHref}
          backLabel={backHref === "/dashboard" ? "Quay lại Trang chủ" : "Quay lại trang trước"}
        />

        <main className="flex-1 px-[var(--gp-screen-content-padding)] pb-28 pt-5 lg:pb-14">
          {error ? (
            <p
              role="alert"
              className="mb-4 rounded-xl border border-[var(--gp-danger)] bg-[var(--gp-danger-soft)] px-4 py-3 text-sm font-medium text-[var(--gp-danger)]" style={{ fontSize: "var(--gp-customer-type-support-body-size)", fontWeight: "var(--gp-customer-type-weight-500)" }}
            >
              {error}
            </p>
          ) : null}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)] lg:items-start">
            <section className="flex flex-col gap-4 rounded-[var(--gp-radius-card)] border border-[var(--gp-outline)] bg-[var(--gp-surface)] p-5">
              <div>
                <h2 className="text-base font-bold text-[var(--gp-on-surface)]" style={{ fontSize: "var(--gp-customer-type-support-section-size)", fontWeight: "var(--gp-customer-type-heading-weight)" }}>
                  Hội thoại đơn hàng
                </h2>
                <p className="mt-1 text-xs leading-5 text-[var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-support-meta-size)" }}>
                  Nhập mã đơn hàng để mở cuộc trò chuyện mới hoặc chọn hội thoại bên dưới.
                </p>
              </div>

              <div className="flex gap-2">
                <input
                  value={order}
                  onChange={(e) => setOrder(e.target.value)}
                  placeholder="Nhập mã đơn hàng..."
                  aria-label="Mã đơn hàng"
                  className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] px-3.5 text-sm text-[var(--gp-on-surface)] outline-none placeholder:text-[var(--gp-muted-text)] focus:border-[var(--gp-accent-ring)] focus:bg-[var(--gp-surface)]" style={{ fontSize: "var(--gp-customer-type-support-body-size)" }}
                />
                <button
                  type="button"
                  disabled={busy || !canRead || !order.trim()}
                  className="min-h-11 shrink-0 rounded-xl bg-[var(--gp-primary)] px-4 text-sm font-bold text-[var(--gp-on-primary)] transition hover:brightness-105 disabled:opacity-50"
                  onClick={() =>
                    void act("/api/support/threads", { orderId: order.trim() })
                  } style={{ fontSize: "var(--gp-customer-type-support-body-size)", fontWeight: "var(--gp-customer-type-button-weight)" }}
                >
                  Mở
                </button>
              </div>

              {!initialized || (canRead && threadsQuery.isPending) ? (
                <CustomerReadFeedback message="Đang tải hội thoại đơn hàng…" />
              ) : !userId ? (
                <CustomerReadFeedback message="Vui lòng đăng nhập để xem hội thoại." />
              ) : !storeId ? (
                <CustomerReadFeedback message="Vui lòng chọn cửa hàng để xem hội thoại." />
              ) : threadsQuery.isError && items.length === 0 ? (
                <CustomerReadFeedback error message="Không tải được hội thoại đơn hàng." pending={threadsQuery.isFetching} onRetry={() => void threadsQuery.refetch()} />
              ) : items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] px-4 py-6 text-center text-xs text-[var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-support-meta-size)" }}>
                  Chưa có hội thoại nào cho đơn hàng của bạn.
                </div>
              ) : (
                <div className="space-y-2">
                  {threadsQuery.isError ? <CustomerReadFeedback error message="Chưa cập nhật được hội thoại. Danh sách đã tải vẫn được giữ lại." pending={threadsQuery.isFetching} onRetry={() => void threadsQuery.refetch()} /> : null}
                  {items.map((item) => {
                    const active = id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setId(item.id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-3 text-left text-sm transition ${
                          active
                            ? "border-[var(--gp-accent-ring)] bg-[var(--gp-accent-soft)] text-[var(--gp-accent-text)] font-bold"
                            : "border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] text-[var(--gp-on-surface)] font-medium hover:border-[var(--gp-accent-ring)]"
                        }`} style={{ fontSize: "var(--gp-customer-type-support-body-size)", fontWeight: active ? "var(--gp-customer-type-label-weight)" : "var(--gp-customer-type-weight-500)" }}
                      >
                        <span>Đơn #{item.order_id.slice(0, 8).toUpperCase()}</span>
                        <span className="rounded-full bg-[var(--gp-surface)] px-2.5 py-0.5 text-xs font-semibold text-[var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-support-meta-size)", fontWeight: "var(--gp-customer-type-label-weight)" }}>
                          {formatThreadStatus(item.status)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {id ? (
              <section className="flex min-h-[420px] flex-col rounded-[var(--gp-radius-card)] border border-[var(--gp-outline)] bg-[var(--gp-surface)] p-5">
                <div className="mb-3 flex items-center gap-2 border-b border-[var(--gp-outline)] pb-3">
                  <MessageSquare
                    size={17}
                    className="text-[var(--gp-accent-text)]"
                    aria-hidden="true"
                  />
                  <h2 className="text-base font-bold text-[var(--gp-on-surface)]" style={{ fontSize: "var(--gp-customer-type-support-section-size)", fontWeight: "var(--gp-customer-type-heading-weight)" }}>
                    Nội dung trao đổi
                  </h2>
                </div>

                <div
                  className="min-h-60 flex-1 space-y-3 overflow-y-auto py-2"
                  aria-live="polite"
                >
                  {messagesQuery.isPending ? (
                    <CustomerReadFeedback message="Đang tải tin nhắn…" />
                  ) : messagesQuery.isError && lines.length === 0 ? (
                    <CustomerReadFeedback error message="Không tải được tin nhắn." pending={messagesQuery.isFetching} onRetry={() => void messagesQuery.refetch()} />
                  ) : lines.length === 0 ? (
                    <p className="py-10 text-center text-sm text-[var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-support-body-size)" }}>
                      Chưa có tin nhắn nào. Hãy gửi câu hỏi cho cửa hàng bên dưới.
                    </p>
                  ) : (
                    <>
                    {messagesQuery.isError ? <CustomerReadFeedback error message="Chưa cập nhật được tin nhắn. Nội dung đã tải vẫn được giữ lại." pending={messagesQuery.isFetching} onRetry={() => void messagesQuery.refetch()} /> : null}
                    {lines.map((item) => {
                      const isCustomer =
                        item.sender_role.toLowerCase() === "customer";
                      return (
                        <div
                          key={item.id}
                          className={`flex ${isCustomer ? "justify-end" : "justify-start"}`}
                        >
                          <div
                            className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-6 ${
                              isCustomer
                                ? "rounded-br-md bg-[var(--gp-primary)] text-[var(--gp-on-primary)]"
                                : "rounded-bl-md border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] text-[var(--gp-on-surface)]"
                            }`} style={{ fontSize: "var(--gp-customer-type-support-body-size)" }}
                          >
                            <p
                              className={`mb-1 text-xs font-bold ${
                                isCustomer
                                  ? "opacity-85"
                                  : "text-[var(--gp-accent-text)]"
                              }`} style={{ fontSize: "var(--gp-customer-type-support-meta-size)", fontWeight: "var(--gp-customer-type-label-weight)" }}
                            >
                              {formatSenderRole(item.sender_role)}
                            </p>
                            <p className="whitespace-pre-wrap break-words">
                              {item.body}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                    </>
                  )}
                </div>

                <form
                  className="mt-3 flex items-center gap-2 border-t border-[var(--gp-outline)] pt-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!busy && canRead && text.trim()) {
                      void act(`/api/support/threads/${id}/messages`, {
                        body: text.trim(),
                      });
                    }
                  }}
                >
                  <input
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    maxLength={2000}
                    placeholder="Nhập tin nhắn gửi cửa hàng..."
                    aria-label="Tin nhắn"
                    className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] px-4 text-sm text-[var(--gp-on-surface)] outline-none placeholder:text-[var(--gp-muted-text)] focus:border-[var(--gp-accent-ring)] focus:bg-[var(--gp-surface)]" style={{ fontSize: "var(--gp-customer-type-support-body-size)" }}
                  />
                  <button
                    type="submit"
                    disabled={busy || !canRead || !text.trim()}
                    aria-label="Gửi tin nhắn"
                    className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--gp-primary)] px-4 text-sm font-bold text-[var(--gp-on-primary)] transition hover:brightness-105 disabled:opacity-50" style={{ fontSize: "var(--gp-customer-type-support-body-size)", fontWeight: "var(--gp-customer-type-button-weight)" }}
                  >
                    <Send size={15} aria-hidden="true" />
                    <span>Gửi</span>
                  </button>
                </form>
              </section>
            ) : (
              <section className="flex min-h-[320px] flex-col items-center justify-center rounded-[var(--gp-radius-card)] border border-dashed border-[var(--gp-outline)] bg-[var(--gp-surface)] p-8 text-center">
                <span className="grid size-14 place-items-center rounded-2xl bg-[var(--gp-accent-soft)] text-[var(--gp-accent-text)]">
                  <Headphones size={26} aria-hidden="true" />
                </span>
                <h2 className="mt-4 text-base font-bold text-[var(--gp-on-surface)]" style={{ fontSize: "var(--gp-customer-type-support-section-size)", fontWeight: "var(--gp-customer-type-heading-weight)" }}>
                  Chọn hoặc mở một hội thoại đơn hàng
                </h2>
                <p className="mt-1.5 max-w-sm text-sm leading-6 text-[var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-support-body-size)" }}>
                  Mọi trao đổi với cửa hàng về tình trạng giao hàng, sản phẩm hoặc hóa đơn của đơn hàng sẽ hiển thị tại đây.
                </p>
              </section>
            )}
          </div>
        </main>

        <NavigationBar />
      </div>
    </div>
  );
}
