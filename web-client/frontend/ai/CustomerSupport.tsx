"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Headphones, MessageSquare, Send } from "lucide-react";
import NavigationBar from "../dashboard/components/NavigationBar";
import StorefrontPageHeader from "../shared/components/StorefrontPageHeader";
import { selectedStoreId } from "@/lib/stores/store-selection";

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

export default function CustomerSupport() {
  const [items, setItems] = useState<Thread[]>([]);
  const [id, setId] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [order, setOrder] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const store = useRef("");

  const load = useCallback(async () => {
    try {
      const storeId = selectedStoreId() ?? "";
      store.current = storeId;
      const result = await api<{ items: Thread[] }>(
        `/api/support/threads${storeId ? `?storeId=${encodeURIComponent(storeId)}` : ""}`,
      );
      if (store.current !== storeId) return;
      setItems(result.items);
      setId((current) =>
        result.items.some((item) => item.id === current)
          ? current
          : (result.items[0]?.id ?? ""),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cần đăng nhập để trao đổi.");
    }
  }, []);

  const messages = useCallback(async () => {
    if (!id) return;
    try {
      const current = id;
      const result = await api<{ items: Line[] }>(
        `/api/support/threads/${id}/messages`,
      );
      if (current === id) setLines(result.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được tin nhắn.");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void messages();
  }, [messages]);

  useEffect(() => {
    if (!id) return;
    const timer = setInterval(() => void messages(), 4000);
    return () => clearInterval(timer);
  }, [id, messages]);

  const act = async (path: string, body: Record<string, string>) => {
    setBusy(true);
    setError("");
    try {
      const data = await api<{ thread?: Thread }>(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (data.thread) {
        setId(data.thread.id);
        setOrder("");
        await load();
      } else {
        setText("");
        await messages();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể gửi yêu cầu.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--gp-canvas)] text-[var(--gp-on-surface)]">
      <div className="mx-auto flex min-h-dvh max-w-[var(--gp-shell-max-width)] flex-col">
        <StorefrontPageHeader
          title="Liên lạc cửa hàng"
          description="Trao đổi trực tiếp với cửa hàng về những đơn hàng bạn đã đặt."
          backHref="/dashboard"
          backLabel="Quay lại Trang chủ"
        />

        <main className="flex-1 px-[var(--gp-screen-content-padding)] pb-28 pt-5 lg:pb-14">
          {error ? (
            <p
              role="alert"
              className="mb-4 rounded-xl border border-[var(--gp-danger)] bg-[var(--gp-danger-soft)] px-4 py-3 text-sm font-medium text-[var(--gp-danger)]"
            >
              {error}
            </p>
          ) : null}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)] lg:items-start">
            <section className="flex flex-col gap-4 rounded-[var(--gp-radius-card)] border border-[var(--gp-outline)] bg-[var(--gp-surface)] p-5">
              <div>
                <h2 className="text-base font-bold text-[var(--gp-on-surface)]">
                  Hội thoại đơn hàng
                </h2>
                <p className="mt-1 text-xs leading-5 text-[var(--gp-muted-text)]">
                  Nhập mã đơn hàng để mở cuộc trò chuyện mới hoặc chọn hội thoại bên dưới.
                </p>
              </div>

              <div className="flex gap-2">
                <input
                  value={order}
                  onChange={(e) => setOrder(e.target.value)}
                  placeholder="Nhập mã đơn hàng..."
                  aria-label="Mã đơn hàng"
                  className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] px-3.5 text-sm text-[var(--gp-on-surface)] outline-none placeholder:text-[var(--gp-muted-text)] focus:border-[var(--gp-accent-ring)] focus:bg-[var(--gp-surface)]"
                />
                <button
                  type="button"
                  disabled={busy || !order.trim()}
                  className="min-h-11 shrink-0 rounded-xl bg-[var(--gp-primary)] px-4 text-sm font-bold text-[var(--gp-on-primary)] transition hover:brightness-105 disabled:opacity-50"
                  onClick={() =>
                    void act("/api/support/threads", { orderId: order.trim() })
                  }
                >
                  Mở
                </button>
              </div>

              {items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] px-4 py-6 text-center text-xs text-[var(--gp-muted-text)]">
                  Chưa có hội thoại nào cho đơn hàng của bạn.
                </div>
              ) : (
                <div className="space-y-2">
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
                        }`}
                      >
                        <span>Đơn #{item.order_id.slice(0, 8).toUpperCase()}</span>
                        <span className="rounded-full bg-[var(--gp-surface)] px-2.5 py-0.5 text-xs font-semibold text-[var(--gp-muted-text)]">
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
                  <h2 className="text-base font-bold text-[var(--gp-on-surface)]">
                    Nội dung trao đổi
                  </h2>
                </div>

                <div
                  className="min-h-60 flex-1 space-y-3 overflow-y-auto py-2"
                  aria-live="polite"
                >
                  {lines.length === 0 ? (
                    <p className="py-10 text-center text-sm text-[var(--gp-muted-text)]">
                      Chưa có tin nhắn nào. Hãy gửi câu hỏi cho cửa hàng bên dưới.
                    </p>
                  ) : (
                    lines.map((item) => {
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
                            }`}
                          >
                            <p
                              className={`mb-1 text-xs font-bold ${
                                isCustomer
                                  ? "opacity-85"
                                  : "text-[var(--gp-accent-text)]"
                              }`}
                            >
                              {formatSenderRole(item.sender_role)}
                            </p>
                            <p className="whitespace-pre-wrap break-words">
                              {item.body}
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <form
                  className="mt-3 flex items-center gap-2 border-t border-[var(--gp-outline)] pt-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!busy && text.trim()) {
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
                    className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] px-4 text-sm text-[var(--gp-on-surface)] outline-none placeholder:text-[var(--gp-muted-text)] focus:border-[var(--gp-accent-ring)] focus:bg-[var(--gp-surface)]"
                  />
                  <button
                    type="submit"
                    disabled={busy || !text.trim()}
                    aria-label="Gửi tin nhắn"
                    className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--gp-primary)] px-4 text-sm font-bold text-[var(--gp-on-primary)] transition hover:brightness-105 disabled:opacity-50"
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
                <h2 className="mt-4 text-base font-bold text-[var(--gp-on-surface)]">
                  Chọn hoặc mở một hội thoại đơn hàng
                </h2>
                <p className="mt-1.5 max-w-sm text-sm leading-6 text-[var(--gp-muted-text)]">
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
