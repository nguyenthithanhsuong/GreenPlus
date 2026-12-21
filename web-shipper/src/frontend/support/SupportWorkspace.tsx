"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState, useLayoutEffect } from "react";
import {
  ArrowLeft,
  ArrowDown,
  ChevronRight,
  Headphones,
  LoaderCircle,
  MessageCircle,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Store as StoreIcon,
} from "lucide-react";
import ShipperShell from "../shared/ShipperShell";
import {
  chooseSupportContext,
  supportId,
  supportReturnTo,
  supportReturnAction,
} from "../../lib/support-navigation.mjs";
import { supportCopy, type CopyKey } from "./support-copy";
import {
  apiRoot,
  errorText,
  supportJson,
  useSupportContext,
  useSupportDrafts,
  useSupportLocale,
  useSupportMessages,
  useSupportThreads,
  type Mode,
  type Thread,
} from "./support-model";
import styles from "./SupportWorkspace.module.css";

export type SupportEntry = {
  mode?: Mode;
  initialOrderId?: string;
  initialStoreId?: string;
  returnTo?: string;
};
export default function SupportWorkspace({
  mode = "order",
  initialOrderId = "",
  initialStoreId = "",
  returnTo = "/",
}: SupportEntry) {
  const context = useSupportContext();
  const { locale, change: changeLocale } = useSupportLocale();
  const t = (key: CopyKey) => supportCopy(locale, key);
  const [storeId, setStoreId] = useState("");
  const [orderId, setOrderId] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [showChat, setShowChat] = useState(false);
  const [scrollPosition, setScrollPosition] = useState({
    key: "",
    away: false,
  });
  const [invalidContext, setInvalidContext] = useState(false);
  const [busyKey, setBusyKey] = useState("");
  const [actionError, setActionError] = useState({ key: "", text: "" });
  const threads = useSupportThreads(mode, storeId);
  const selected = threads.items.find((thread) => thread.id === selectedId);
  const messages = useSupportMessages(mode, storeId, selected?.id || "");
  const drafts = useSupportDrafts(context.data?.userId || "");
  const conversationKey = mode + ":" + storeId + ":" + (selected?.id || "");
  const createKey = mode + ":" + storeId + ":new";
  const activeScope = useRef("");
  const activeConversation = useRef("");
  useLayoutEffect(() => {
    activeScope.current = mode + ":" + storeId;
    activeConversation.current = conversationKey;
  }, [mode, storeId, conversationKey]);
  const mutation = useRef(false),
    mounted = useRef(true),
    nearBottom = useRef(true);
  const focusVersion = useRef(0);
  const viewport = useRef<HTMLDivElement>(null),
    layout = useRef<HTMLDivElement>(null);
  const formId = useId(),
    back = supportReturnTo(returnTo);
  const returnAction = supportReturnAction(
    back,
    mode === "staff" ? "/support/live" : "/support",
  );
  const orders = (context.data?.orders || []).filter(
    (order) => order.store_id === storeId,
  );
  const orderFor = (thread: Thread) =>
    (context.data?.orders || []).find(
      (order) =>
        order.order_id === thread.order_id && order.store_id === storeId,
    );
  const store = context.data?.stores.find((item) => item.id === storeId);
  const selectedOrder = orders.find((order) => order.order_id === orderId);
  const titleFor = (thread: Thread) =>
    mode === "staff"
      ? thread.subject || t("staff")
      : orderFor(thread)?.customer_name ||
        t("order") + " #" + thread.order_id?.slice(0, 8);
  const statusLabel = (status: string) =>
    t(
      status === "open"
        ? "open"
        : ["closed", "resolved"].includes(status)
          ? "resolved"
          : "unknown",
    );
  const time = (value: string) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          day: "2-digit",
          month: "2-digit",
        }).format(date)
      : "";
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!context.data) return;
    focusVersion.current++;
    const chosen = chooseSupportContext(
      context.data.stores,
      context.data.orders,
      initialStoreId,
      mode === "order" ? initialOrderId : "",
    );
    setStoreId(chosen.storeId);
    setOrderId(chosen.orderId);
    setInvalidContext(chosen.invalid);
    setSelectedId("");
    setShowChat(false);
  }, [context.data, mode, initialOrderId, initialStoreId]);
  useEffect(() => {
    if (mode !== "order" || !orderId || selectedId) return;
    const existing = threads.items.find(
      (thread) => thread.order_id === orderId,
    );
    if (existing) {
      setSelectedId(existing.id);
      setShowChat(true);
      nearBottom.current = true;
    }
  }, [mode, orderId, selectedId, threads.items]);
  useEffect(() => {
    const visual = window.visualViewport;
    const sync = () => {
      layout.current?.style.setProperty(
        "--support-keyboard-offset",
        `${visual ? Math.max(0, window.innerHeight - visual.height - visual.offsetTop) : 0}px`,
      );
      layout.current?.style.setProperty(
        "--support-viewport-top",
        `${visual?.offsetTop || 0}px`,
      );
    };
    sync();
    visual?.addEventListener("resize", sync);
    visual?.addEventListener("scroll", sync);
    return () => {
      visual?.removeEventListener("resize", sync);
      visual?.removeEventListener("scroll", sync);
    };
  }, []);
  useEffect(() => {
    nearBottom.current = true;
  }, [conversationKey]);
  useEffect(() => {
    if (nearBottom.current && viewport.current)
      viewport.current.scrollTop = viewport.current.scrollHeight;
  }, [messages.items, conversationKey]);

  function chooseStore(value: string) {
    if (!context.data?.stores.some((item) => item.id === value)) return;
    focusVersion.current++;
    setStoreId(value);
    setOrderId("");
    setSelectedId("");
    setShowChat(false);
    setInvalidContext(false);
  }
  function chooseThread(thread: Thread) {
    focusVersion.current++;
    setSelectedId(thread.id);
    setOrderId(thread.order_id || "");
    setShowChat(true);
    nearBottom.current = true;
  }
  async function createConversation() {
    if (mutation.current || !storeId || !drafts.ready || context.data?.preview)
      return;
    if (mode === "order" && !selectedOrder) return;
    const originalSubject = drafts.value(createKey),
      subject = originalSubject.trim(),
      scope = mode + ":" + storeId;
    if (mode === "staff" && (subject.length < 3 || subject.length > 160))
      return;
    const existing =
      mode === "order"
        ? threads.items.find((thread) => thread.order_id === orderId)
        : null;
    if (existing) {
      chooseThread(existing);
      return;
    }
    mutation.current = true;
    setBusyKey(createKey);
    setActionError({ key: createKey, text: "" });
    const version = focusVersion.current;
    try {
      const record = await supportJson<Thread>(apiRoot(mode), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId,
          ...(mode === "order" ? { orderId } : { subject }),
        }),
      });
      if (
        !supportId(record.id) ||
        record.store_id !== storeId ||
        (mode === "order" && record.order_id !== orderId)
      )
        throw new Error(t("createError"));
      if (!mounted.current) return;
      if (mode === "staff") drafts.clearSent(createKey, originalSubject);
      if (activeScope.current !== scope || focusVersion.current !== version)
        return;
      threads.add(record);
      setSelectedId(record.id);
      setShowChat(true);
      nearBottom.current = true;
      threads.retry();
    } catch (error) {
      if (mounted.current)
        setActionError({
          key: createKey,
          text: errorText(error, t("createError")),
        });
    } finally {
      mutation.current = false;
      if (mounted.current) setBusyKey("");
    }
  }
  async function send() {
    const text = drafts.value(conversationKey);
    if (
      mutation.current ||
      !selected ||
      selected.status !== "open" ||
      !text.trim() ||
      !drafts.ready
    )
      return;
    mutation.current = true;
    setBusyKey(conversationKey);
    setActionError({ key: conversationKey, text: "" });
    try {
      await supportJson(
        apiRoot(mode) + "/" + encodeURIComponent(selected.id) + "/messages",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ storeId, body: text }),
        },
      );
      if (!mounted.current) return;
      drafts.clearSent(conversationKey, text);
      if (activeConversation.current === conversationKey) {
        nearBottom.current = true;
        messages.retry();
        threads.retry();
      }
    } catch (error) {
      if (mounted.current) {
        setActionError({
          key: conversationKey,
          text: errorText(error, t("sendError")),
        });
        if (activeConversation.current === conversationKey) {
          messages.retry();
          threads.retry();
        }
      }
    } finally {
      mutation.current = false;
      if (mounted.current) setBusyKey("");
    }
  }
  const modeLink = (next: Mode) => {
    const query = new URLSearchParams({ returnTo: back });
    if (storeId) query.set("storeId", storeId);
    return (next === "order" ? "/support" : "/support/live") + "?" + query;
  };
  const currentDraft = drafts.value(conversationKey),
    requestDraft = drafts.value(createKey),
    isReadOnly = selected?.status !== "open";
  return (
    <ShipperShell
      title={t(mode === "order" ? "orderTitle" : "staffTitle")}
      description={t(mode === "order" ? "orderIntro" : "staffIntro")}
      icon={mode === "order" ? "support" : "message"}
    >
      <div
        ref={layout}
        className={styles.root}
        data-support-workspace
        data-mode={mode}
        data-chat-open={showChat && !!selected}
      >
        <div className={styles.toolbar}>
          {returnAction && (
            <Link
              href={returnAction.href}
              prefetch={false}
              className={styles.back}
            >
              <ArrowLeft size={18} />
              {t(returnAction.label)}
            </Link>
          )}
          <label className={styles.language}>
            {t("language")}
            <select
              aria-label={t("language")}
              value={locale}
              onChange={(e) => changeLocale(e.target.value)}
            >
              <option value="vi">Tiếng Việt</option>
              <option value="en">English</option>
            </select>
          </label>
        </div>
        <nav
          className={styles.modes}
          aria-label={locale === "vi" ? "Loại liên lạc" : "Communication type"}
        >
          <Link
            prefetch={false}
            href={modeLink("order")}
            aria-current={mode === "order" ? "page" : undefined}
          >
            <MessageCircle size={18} />
            {t("orders")}
          </Link>
          <Link
            prefetch={false}
            href={modeLink("staff")}
            aria-current={mode === "staff" ? "page" : undefined}
          >
            <Headphones size={18} />
            {t("staff")}
          </Link>
        </nav>
        <p className={styles.intro}>
          {t(mode === "order" ? "orderIntro" : "staffIntro")}
        </p>
        {context.loading && !context.data ? (
          <p className={styles.feedback} role="status">
            <LoaderCircle className={styles.spinner} size={18} />
            {t("loading")}
          </p>
        ) : null}
        {context.error ? (
          <div className={styles.error} role="alert">
            <p>{context.error}</p>
            <button onClick={context.retry}>{t("retry")}</button>
          </div>
        ) : null}
        {context.data?.preview ? (
          <p className={styles.feedback}>{t("preview")}</p>
        ) : null}
        {context.data &&
        !context.data.preview &&
        !context.data.stores.length ? (
          <p className={styles.feedback}>{t("noStores")}</p>
        ) : null}
        {invalidContext ? (
          <p role="alert" className={styles.error}>
            {t("invalidContext")}
          </p>
        ) : null}
        {!!storeId && (
          <>
            <div className={styles.scope}>
              <StoreIcon size={18} aria-hidden="true" />
              {context.data!.stores.length > 1 ? (
                <label>
                  {t("store")}
                  <select
                    aria-label={t("store")}
                    value={storeId}
                    onChange={(e) => chooseStore(e.target.value)}
                  >
                    {context.data!.stores.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <span>{store?.name}</span>
              )}
            </div>
            <div
              className={styles.workspace}
              data-view={showChat && selected ? "chat" : "list"}
            >
              <aside className={styles.sidebar} aria-label={t("conversations")}>
                <form
                  className={styles.newConversation}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void createConversation();
                  }}
                >
                  <label htmlFor={formId}>
                    {t(mode === "order" ? "chooseOrder" : "subject")}
                  </label>
                  {mode === "order" ? (
                    <select
                      id={formId}
                      value={orderId}
                      onChange={(e) => {
                        focusVersion.current++;
                        setOrderId(e.target.value);
                        setSelectedId("");
                        setShowChat(false);
                        setInvalidContext(false);
                      }}
                      disabled={!orders.length}
                    >
                      <option value="">{t("choosePlaceholder")}</option>
                      {orders.map((order) => (
                        <option key={order.order_id} value={order.order_id}>
                          {order.customer_name} · #{order.order_id.slice(0, 8)}{" "}
                          · {t(order.status)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={formId}
                      value={requestDraft}
                      maxLength={160}
                      placeholder={t("subjectPlaceholder")}
                      onChange={(e) => drafts.set(createKey, e.target.value)}
                      disabled={!drafts.ready}
                    />
                  )}
                  {mode === "order" && !orders.length ? (
                    <p className={styles.muted}>{t("noOrders")}</p>
                  ) : null}
                  <button
                    className={styles.primary}
                    type="submit"
                    disabled={
                      !!busyKey ||
                      !drafts.ready ||
                      threads.loading ||
                      (mode === "order"
                        ? !selectedOrder
                        : requestDraft.trim().length < 3)
                    }
                  >
                    {busyKey === createKey ? (
                      <LoaderCircle size={17} className={styles.spinner} />
                    ) : (
                      <MessageSquarePlus size={17} />
                    )}{" "}
                    {t(
                      busyKey === createKey
                        ? "loading"
                        : mode === "order"
                          ? "start"
                          : "create",
                    )}
                  </button>
                  {actionError.key === createKey && actionError.text ? (
                    <p role="alert" className={styles.error}>
                      {actionError.text}
                    </p>
                  ) : null}
                </form>
                <div className={styles.listHeading}>
                  <h2>
                    {t("conversations")}{" "}
                    <span>{threads.loading ? "—" : threads.items.length}</span>
                  </h2>
                  <button
                    aria-label={t("refresh")}
                    onClick={threads.retry}
                    disabled={threads.refreshing}
                  >
                    <RefreshCw
                      size={17}
                      className={threads.refreshing ? styles.spinner : ""}
                    />
                  </button>
                </div>
                {threads.error ? (
                  <div role="alert" className={styles.error}>
                    <p>{threads.error}</p>
                    <button onClick={threads.retry}>{t("retry")}</button>
                  </div>
                ) : null}
                {threads.loading ? (
                  <p role="status" className={styles.feedback}>
                    {t("loading")}
                  </p>
                ) : (
                  <div className={styles.threadList}>
                    {threads.items.map((thread) => (
                      <button
                        key={thread.id}
                        className={styles.thread}
                        data-selected={selectedId === thread.id}
                        aria-pressed={selectedId === thread.id}
                        onClick={() => chooseThread(thread)}
                      >
                        <span className={styles.threadTitle}>
                          {titleFor(thread)}
                          <ChevronRight size={17} />
                        </span>
                        {mode === "order" ? (
                          <span className={styles.muted}>
                            {t("order")} #{thread.order_id?.slice(0, 8)}
                          </span>
                        ) : null}
                        <span className={styles.threadMeta}>
                          <span data-open={thread.status === "open"}>
                            {statusLabel(thread.status)}
                          </span>
                          {thread.created_at ? (
                            <time dateTime={thread.created_at}>
                              {time(thread.created_at)}
                            </time>
                          ) : null}
                        </span>
                      </button>
                    ))}
                    {!threads.items.length && !threads.error ? (
                      <div className={styles.empty}>
                        <MessageCircle size={25} />
                        <h3>{t("noThreads")}</h3>
                        <p>
                          {t(
                            mode === "order"
                              ? "noThreadsHint"
                              : "noInquiriesHint",
                          )}
                        </p>
                      </div>
                    ) : null}
                  </div>
                )}
                <p className={styles.listHint}>{t("recentLimit")}</p>
              </aside>
              <section className={styles.chatPanel} aria-label={t("messages")}>
                {!selected ? (
                  <div className={styles.empty}>
                    <MessageCircle size={32} />
                    <h2>{t("chooseConversation")}</h2>
                    <p>{t("draftHint")}</p>
                  </div>
                ) : (
                  <>
                    <header className={styles.chatHeader}>
                      <button
                        className={styles.mobileBack}
                        aria-label={t("conversations")}
                        onClick={() => setShowChat(false)}
                      >
                        <ArrowLeft size={20} />
                      </button>
                      <div className={styles.chatTitle}>
                        <h2>{titleFor(selected)}</h2>
                        <p>
                          {mode === "order"
                            ? `${t("order")} #${selected.order_id?.slice(0, 8)} · `
                            : ""}
                          {statusLabel(selected.status)}
                        </p>
                        <p>{store?.name}</p>
                      </div>
                      {returnAction && (
                        <Link
                          href={returnAction.href}
                          prefetch={false}
                          className={styles.chatReturn}
                        >
                          <ArrowLeft size={18} />
                          <span>{t(returnAction.label)}</span>
                        </Link>
                      )}
                    </header>
                    <div
                      className={styles.messageViewport}
                      ref={viewport}
                      onScroll={() => {
                        const el = viewport.current;
                        if (el) {
                          nearBottom.current =
                            el.scrollHeight - el.clientHeight - el.scrollTop <
                            100;
                          const away = !nearBottom.current;
                          setScrollPosition((previous) =>
                            previous.key === conversationKey &&
                            previous.away === away
                              ? previous
                              : { key: conversationKey, away },
                          );
                        }
                      }}
                      tabIndex={-1}
                      role="log"
                      aria-label={t("messages")}
                      aria-live="polite"
                      aria-relevant="additions text"
                    >
                      {messages.error ? (
                        <div className={styles.error} role="alert">
                          <p>{messages.error}</p>
                          <button onClick={messages.retry}>{t("retry")}</button>
                        </div>
                      ) : null}
                      {messages.loading ? (
                        <p role="status" className={styles.feedback}>
                          {t("loading")}
                        </p>
                      ) : null}
                      {!messages.loading &&
                      !messages.error &&
                      !messages.items.length ? (
                        <p className={styles.empty}>{t("noMessages")}</p>
                      ) : null}
                      {messages.items.map((line) => {
                        const own = line.sender_id === context.data?.userId;
                        const label = own
                          ? t("you")
                          : line.sender_role === "customer"
                            ? orderFor(selected)?.customer_name || t("customer")
                            : t(
                                ([
                                  "shipper",
                                  "manager",
                                  "employee",
                                  "admin",
                                ].includes(line.sender_role)
                                  ? line.sender_role
                                  : "employee") as CopyKey,
                              );
                        return (
                          <article
                            key={line.id}
                            className={styles.bubble}
                            data-own={own}
                          >
                            <strong>{label}</strong>
                            <p>{line.body}</p>
                            <time dateTime={line.created_at}>
                              {time(line.created_at)}
                            </time>
                          </article>
                        );
                      })}
                    </div>
                    <div className={styles.composer}>
                      {actionError.key === conversationKey &&
                      actionError.text ? (
                        <p role="alert" className={styles.error}>
                          {actionError.text}
                        </p>
                      ) : null}
                      {isReadOnly ? (
                        <p className={styles.closed}>{t("closed")}</p>
                      ) : (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void send();
                          }}
                        >
                          <label
                            className={styles.srOnly}
                            htmlFor={formId + "-message"}
                          >
                            {t("messageLabel")}
                          </label>
                          <textarea
                            id={formId + "-message"}
                            aria-label={t("messageLabel")}
                            rows={2}
                            maxLength={2000}
                            value={currentDraft}
                            onChange={(e) =>
                              drafts.set(conversationKey, e.target.value)
                            }
                            placeholder={t("messagePlaceholder")}
                            disabled={
                              !drafts.ready || busyKey === conversationKey
                            }
                          />
                          <button
                            type="submit"
                            className={styles.primary}
                            disabled={
                              !!busyKey || !currentDraft.trim() || !drafts.ready
                            }
                          >
                            {busyKey === conversationKey ? (
                              <LoaderCircle
                                size={18}
                                className={styles.spinner}
                              />
                            ) : (
                              <Send size={18} />
                            )}
                            <span>
                              {t(
                                busyKey === conversationKey
                                  ? "sending"
                                  : "send",
                              )}
                            </span>
                          </button>
                        </form>
                      )}
                      <div className={styles.composerHint}>
                        <span>
                          {isReadOnly ? "" : `${currentDraft.length}/2000`}
                        </span>
                        {messages.items.length > 0 &&
                          scrollPosition.key === conversationKey &&
                          scrollPosition.away && (
                            <button
                              onClick={() => {
                                nearBottom.current = true;
                                setScrollPosition({
                                  key: conversationKey,
                                  away: false,
                                });
                                viewport.current?.scrollTo({
                                  top: viewport.current.scrollHeight,
                                });
                                viewport.current?.focus({
                                  preventScroll: true,
                                });
                              }}
                            >
                              <ArrowDown size={14} />
                              {t("latest")}
                            </button>
                          )}
                      </div>
                    </div>
                  </>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </ShipperShell>
  );
}
