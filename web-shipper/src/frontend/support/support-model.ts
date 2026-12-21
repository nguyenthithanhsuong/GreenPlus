import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Delivery } from "../../lib/delivery-types";
import { supportId } from "../../lib/support-navigation.mjs";
import type { Locale } from "./support-copy";

export type Store = { id: string; name: string };
export type Context = {
  userId: string;
  preview: boolean;
  stores: Store[];
  orders: Delivery[];
};
export type Thread = {
  id: string;
  store_id: string;
  status: string;
  order_id?: string;
  subject?: string;
  created_at?: string;
};
export type Message = {
  id: string;
  sender_id?: string;
  sender_role: string;
  body: string;
  created_at: string;
};
export type Mode = "order" | "staff";
export const apiRoot = (mode: Mode) =>
  mode === "order" ? "/api/support/threads" : "/api/support/inquiries";
export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export async function supportJson<T>(
  url: string,
  init?: RequestInit,
): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (init?.signal?.aborted) controller.abort();
  init?.signal?.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(cancel, 25000);
  try {
    const response = await fetch(url, {
      credentials: "same-origin",
      cache: "no-store",
      ...init,
      signal: controller.signal,
    });
    const value = await response.json().catch(() => null);
    if (!response.ok)
      throw new RequestError(
        value?.error || "Không tải được dữ liệu. Vui lòng thử lại.",
        response.status,
      );
    if (!value) throw new RequestError("Dữ liệu trả về không hợp lệ.", 502);
    return value as T;
  } catch (error) {
    if (controller.signal.aborted && !init?.signal?.aborted)
      throw new RequestError(
        "Kết nối mất nhiều thời gian. Hãy làm mới hội thoại để kiểm tra kết quả trước khi gửi lại.",
        408,
      );
    throw error;
  } finally {
    clearTimeout(timeout);
    init?.signal?.removeEventListener("abort", cancel);
  }
}
export const errorText = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;
export function useSupportContext() {
  const [state, setState] = useState<{
    data: Context | null;
    error: string;
    loading: boolean;
  }>({ data: null, error: "", loading: true });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void supportJson<Context>("/api/shipper/support-context", {
      signal: controller.signal,
    })
      .then((data) => {
        if (
          !supportId(data.userId) ||
          !Array.isArray(data.stores) ||
          !Array.isArray(data.orders) ||
          data.stores.some((s) => !supportId(s.id))
        )
          throw new Error("Ngữ cảnh liên lạc không hợp lệ.");
        if (!controller.signal.aborted)
          setState({ data, error: "", loading: false });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setState((previous) => ({
            ...previous,
            error: errorText(error, ""),
            loading: false,
          }));
      });
    return () => controller.abort();
  }, [retry]);
  return {
    ...state,
    retry: () => {
      setState((s) => ({ ...s, error: "", loading: true }));
      setRetry((n) => n + 1);
    },
  };
}
export function useSupportThreads(mode: Mode, storeId: string) {
  const key = mode + ":" + storeId;
  const current = useRef(key);
  current.current = key;
  const [state, setState] = useState<{
    key: string;
    items: Thread[];
    error: string;
    loaded: boolean;
    refreshing: boolean;
  }>({ key: "", items: [], error: "", loaded: false, refreshing: false });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!storeId) return;
    let active = true,
      inFlight = false;
    let controller: AbortController | null = null;
    async function refresh() {
      if (inFlight) return;
      inFlight = true;
      controller = new AbortController();
      setState((s) => (s.key === key ? { ...s, refreshing: true } : s));
      try {
        const data = await supportJson<{ items: Thread[] }>(
          apiRoot(mode) + "?storeId=" + encodeURIComponent(storeId),
          { signal: controller.signal },
        );
        if (
          !Array.isArray(data.items) ||
          data.items.some((t) => !supportId(t.id) || t.store_id !== storeId)
        )
          throw new Error("Danh sách hội thoại không hợp lệ.");
        if (active && current.current === key)
          setState({
            key,
            items: data.items,
            error: "",
            loaded: true,
            refreshing: false,
          });
      } catch (error) {
        if (active && !controller.signal.aborted && current.current === key)
          setState((s) => ({
            key,
            items: s.key === key ? s.items : [],
            error: errorText(error, ""),
            loaded: s.key === key && s.loaded,
            refreshing: false,
          }));
      } finally {
        inFlight = false;
      }
    }
    void refresh();
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 15000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [mode, storeId, key, retry]);
  const add = (thread: Thread) =>
    setState((s) =>
      current.current === key
        ? {
            key,
            items: [
              thread,
              ...(s.key === key
                ? s.items.filter((t) => t.id !== thread.id)
                : []),
            ],
            error: "",
            loaded: true,
            refreshing: false,
          }
        : s,
    );
  return {
    items: state.key === key ? state.items : [],
    error: state.key === key ? state.error : "",
    loading: state.key !== key || (!state.loaded && !state.error),
    refreshing: state.key === key && state.refreshing,
    retry: () => setRetry((n) => n + 1),
    add,
  };
}
export function useSupportMessages(
  mode: Mode,
  storeId: string,
  threadId: string,
) {
  const key = mode + ":" + storeId + ":" + threadId;
  const current = useRef(key);
  current.current = key;
  const [state, setState] = useState<{
    key: string;
    items: Message[];
    error: string;
    loaded: boolean;
  }>({ key: "", items: [], error: "", loaded: false });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!storeId || !threadId) return;
    let active = true,
      inFlight = false;
    let controller: AbortController | null = null;
    async function refresh() {
      if (inFlight) return;
      inFlight = true;
      controller = new AbortController();
      try {
        const data = await supportJson<{ items: Message[] }>(
          apiRoot(mode) +
            "/" +
            encodeURIComponent(threadId) +
            "/messages?storeId=" +
            encodeURIComponent(storeId),
          { signal: controller.signal },
        );
        if (
          !Array.isArray(data.items) ||
          data.items.some((m) => !supportId(m.id) || typeof m.body !== "string")
        )
          throw new Error("Dữ liệu tin nhắn không hợp lệ.");
        if (active && current.current === key)
          setState({ key, items: data.items, error: "", loaded: true });
      } catch (error) {
        if (active && !controller.signal.aborted && current.current === key)
          setState((s) => ({
            key,
            items: s.key === key ? s.items : [],
            error: errorText(error, ""),
            loaded: s.key === key && s.loaded,
          }));
      } finally {
        inFlight = false;
      }
    }
    void refresh();
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 10000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [mode, storeId, threadId, key, retry]);
  return {
    items: state.key === key ? state.items : [],
    error: state.key === key ? state.error : "",
    loading:
      !!threadId && (state.key !== key || (!state.loaded && !state.error)),
    retry: () => setRetry((n) => n + 1),
  };
}
const languageKey = "greenplus.language.v1";
const getLocale = (): Locale => {
  try {
    return localStorage.getItem(languageKey) === "en" ? "en" : "vi";
  } catch {
    return "vi";
  }
};
function subscribeLocale(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener("greenplus-language-change", listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener("greenplus-language-change", listener);
  };
}
export function useSupportLocale() {
  const locale = useSyncExternalStore(
    subscribeLocale,
    getLocale,
    () => "vi" as const,
  );
  const change = (value: string) => {
    try {
      localStorage.setItem(languageKey, value === "en" ? "en" : "vi");
    } catch {
      /* Optional preference. */
    }
    window.dispatchEvent(new Event("greenplus-language-change"));
  };
  return { locale, change };
}
export function useSupportDrafts(userId: string) {
  const [state, setState] = useState<{
    userId: string;
    drafts: Record<string, string>;
  }>({ userId: "", drafts: {} });
  useEffect(() => {
    if (!userId) return;
    let drafts: Record<string, string> = {};
    try {
      const saved = JSON.parse(
        sessionStorage.getItem("gp-shipper-support-drafts:" + userId) || "null",
      );
      if (
        saved &&
        Date.now() - saved.at < 86400000 &&
        saved.drafts &&
        typeof saved.drafts === "object"
      )
        drafts = Object.fromEntries(
          Object.entries(saved.drafts)
            .filter(
              ([key, value]) => key.length < 160 && typeof value === "string",
            )
            .slice(-40)
            .map(([key, value]) => [key, (value as string).slice(0, 2000)]),
        );
    } catch {
      /* Session drafts are optional. */
    }
    setState({ userId, drafts });
  }, [userId]);
  useEffect(() => {
    if (userId && state.userId === userId)
      try {
        sessionStorage.setItem(
          "gp-shipper-support-drafts:" + userId,
          JSON.stringify({ at: Date.now(), drafts: state.drafts }),
        );
      } catch {
        /* Keep in-memory drafts. */
      }
  }, [userId, state]);
  const value = (key: string) =>
    state.userId === userId ? state.drafts[key] || "" : "";
  const set = useCallback(
    (key: string, text: string) =>
      setState((s) => ({
        userId,
        drafts: { ...(s.userId === userId ? s.drafts : {}), [key]: text },
      })),
    [userId],
  );
  const clearSent = useCallback(
    (key: string, sent: string) =>
      setState((s) =>
        s.userId === userId && s.drafts[key] === sent
          ? { ...s, drafts: { ...s.drafts, [key]: "" } }
          : s,
      ),
    [userId],
  );
  return { value, set, clearSent, ready: state.userId === userId };
}
