"use client";
import { useEffect, useLayoutEffect, useRef, useState, useId } from "react";
import Link from "next/link";
import {
  ArrowDown,
  BookOpen,
  BrainCircuit,
  Headphones,
  LoaderCircle,
  Send,
  ShieldAlert,
  Store,
} from "lucide-react";
import ShipperShell from "../shared/ShipperShell";
import { chatMsg } from "../../../../packages/ai-core/MSG.mjs";
import { supportId } from "../../lib/support-navigation.mjs";
import { useSupportContext } from "../support/support-model";
import { shipperChatCopy, type ChatCopyKey } from "./shipper-chat-copy";
import styles from "./ShipperAiChat.module.css";

type Level = "low" | "medium" | "high";
type Locale = "vi" | "en";
type Answer = {
  question: string;
  answer: string;
  mode: string;
  sourceDetails: { id: string; question: string }[];
  degraded: boolean;
  handoff: boolean;
};
type Session = {
  draft: string;
  lines: Answer[];
  conversationId: string;
  error: string;
};
const emptySession: Session = {
  draft: "",
  lines: [],
  conversationId: "",
  error: "",
};
const sourceModes = new Set([
  "retrieval",
  "rag_local",
  "rag_serverless",
  "authorized_order_lookup",
  "hybrid_rag_llm",
  "smalltalk",
  "llm_general",
]);

export default function ShipperAiChat({
  initialStoreId = "",
}: {
  initialStoreId?: string;
}) {
  const context = useSupportContext();
  const [selectedStore, setSelectedStore] = useState(initialStoreId);
  const stores = context.data?.stores || [];
  const storeId = stores.some((store) => store.id === selectedStore)
    ? selectedStore
    : stores[0]?.id || "";
  const store = stores.find((item) => item.id === storeId);
  const [sessions, setSessions] = useState<Record<string, Session>>({});
  const session = sessions[storeId] || emptySession;
  const [level, setLevel] = useState<Level>("low");
  const [locale, setLocale] = useState<Locale>("vi");
  const [pending, setPending] = useState("");
  const [awayStore, setAwayStore] = useState("");
  const msg = (key: Parameters<typeof chatMsg>[1]) => chatMsg(locale, key);
  const copy = (key: ChatCopyKey) => shipperChatCopy(locale, key);
  const busy = !!pending;
  const panel = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  const nearBottom = useRef(true);
  const lastStore = useRef("");
  const inputId = useId();
  const available =
    !!storeId &&
    !!context.data &&
    !context.data.preview &&
    !context.loading &&
    !context.error;
  function updateSession(id: string, change: (current: Session) => Session) {
    setSessions((current) => ({
      ...current,
      [id]: change(current[id] || emptySession),
    }));
  }
  useEffect(() => () => request.current?.abort(), []);
  useLayoutEffect(() => {
    const sync = () => {
      const node = panel.current;
      if (!node) return;
      const visual = window.visualViewport;
      const bottom = Math.min(
        window.innerHeight,
        visual ? visual.height + visual.offsetTop : window.innerHeight,
      );
      const keyboard = window.innerHeight - bottom > 100;
      const nav =
        window.innerWidth < 1024 && !keyboard
          ? document
              .querySelector<HTMLElement>('nav[aria-label="Điều hướng chính"]')
              ?.getBoundingClientRect().height || 68
          : 0;
      const height = Math.max(
        160,
        bottom - node.getBoundingClientRect().top - nav - 16,
      );
      node.style.setProperty("--ai-panel-height", `${Math.min(height, 840)}px`);
    };
    sync();
    window.addEventListener("resize", sync);
    window.visualViewport?.addEventListener("resize", sync);
    window.visualViewport?.addEventListener("scroll", sync);
    return () => {
      window.removeEventListener("resize", sync);
      window.visualViewport?.removeEventListener("resize", sync);
      window.visualViewport?.removeEventListener("scroll", sync);
    };
  }, []);
  useEffect(() => {
    if (lastStore.current !== storeId) {
      nearBottom.current = true;
      lastStore.current = storeId;
    }
    if (!session.lines.length && !pending) {
      if (viewport.current) viewport.current.scrollTop = 0;
      return;
    }
    if (!nearBottom.current) return;
    const frame = requestAnimationFrame(() => {
      if (viewport.current)
        viewport.current.scrollTop = viewport.current.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [session.lines, pending, storeId]);

  async function send() {
    const submittedDraft = session.draft;
    const text = session.draft.trim();
    if (!available || request.current || !text) return;
    if (text.length < 2) {
      updateSession(storeId, (current) => ({
        ...current,
        error: copy("tooShort"),
      }));
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    const requestStore = storeId;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 45000);
    nearBottom.current = true;
    setAwayStore("");
    setPending(text);
    updateSession(requestStore, (current) => ({
      ...current,
      draft: "",
      error: "",
    }));
    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        credentials: "same-origin",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId: requestStore,
          question: text,
          conversationId: session.conversationId || undefined,
          level,
          locale,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || msg("error"));
      if (
        !result ||
        !supportId(result.conversationId) ||
        typeof result.answer !== "string" ||
        !result.answer.trim() ||
        !Array.isArray(result.sourceDetails) ||
        result.sourceDetails.some(
          (source: { id?: unknown; question?: unknown } | null) =>
            !source ||
            typeof source.id !== "string" ||
            typeof source.question !== "string",
        )
      )
        throw new Error(copy("invalid"));
      if (controller.signal.aborted) return;
      updateSession(requestStore, (current) => ({
        ...current,
        conversationId: result.conversationId,
        lines: [
          ...current.lines,
          {
            question: text,
            answer: result.answer,
            mode: result.mode,
            sourceDetails: result.sourceDetails,
            degraded: result.degraded === true,
            handoff: result.handoff === true,
          },
        ],
      }));
    } catch (error) {
      if (!controller.signal.aborted || timedOut)
        updateSession(requestStore, (current) => ({
          ...current,
          draft: current.draft || submittedDraft,
          error: timedOut
            ? copy("timeout")
            : error instanceof Error
              ? error.message
              : msg("error"),
        }));
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted || timedOut) setPending("");
      }
    }
  }
  const staffHref =
    "/support/live?" +
    new URLSearchParams({
      returnTo:
        "/ai/chat" + (storeId ? "?" + new URLSearchParams({ storeId }) : ""),
      ...(storeId ? { storeId } : {}),
    });
  return (
    <ShipperShell
      title={copy("title")}
      description={copy("description")}
      icon="ai"
    >
      <section
        className={styles.panel}
        ref={panel}
        aria-label={copy("chat")}
        data-shipper-ai
      >
        <div className={styles.panelTop}>
          <div className={styles.scope}>
            <Store size={18} aria-hidden="true" />
            {stores.length > 1 ? (
              <label>
                {copy("store")}
                <select
                  value={storeId}
                  aria-label={copy("store")}
                  disabled={busy}
                  onChange={(event) => setSelectedStore(event.target.value)}
                >
                  {stores.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span>
                {context.loading
                  ? copy("loading")
                  : store?.name || copy("store")}
              </span>
            )}
          </div>
          <div
            className={styles.optionFields}
            role="group"
            aria-label={copy("options")}
          >
            <label>
              {msg("level")}
              <select
                value={level}
                aria-label={msg("level")}
                disabled={busy}
                onChange={(event) => setLevel(event.target.value as Level)}
              >
                {(["low", "medium", "high"] as const).map((value) => (
                  <option key={value} value={value}>
                    {msg(value)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {msg("language")}
              <select
                value={locale}
                aria-label={msg("language")}
                disabled={busy}
                onChange={(event) => setLocale(event.target.value as Locale)}
              >
                <option value="vi">Tiếng Việt</option>
                <option value="en">English</option>
              </select>
            </label>
          </div>
          {level === "high" && (
            <aside className={styles.warning}>
              <p>
                <ShieldAlert size={17} aria-hidden="true" />
                {copy("highNotice")}
              </p>
              <details>
                <summary>{copy("privacyDetails")}</summary>
                <p>{msg("highUnverified")}</p>
              </details>
            </aside>
          )}
        </div>
        <div className={styles.messageArea}>
          <div
            className={styles.messages}
            ref={viewport}
            role="log"
            aria-label={copy("chat")}
            aria-live="polite"
            aria-relevant="additions"
            tabIndex={-1}
            onScroll={() => {
              const node = viewport.current;
              if (!node) return;
              nearBottom.current =
                node.scrollHeight - node.clientHeight - node.scrollTop < 100;
              setAwayStore(nearBottom.current ? "" : storeId);
            }}
          >
            {!available ? (
              <div
                className={styles.feedback}
                role={context.error ? "alert" : "status"}
              >
                <BrainCircuit size={30} aria-hidden="true" />
                <p>
                  {context.loading
                    ? copy("loading")
                    : context.error
                      ? copy("unavailable")
                      : context.data?.preview
                        ? copy("preview")
                        : copy("noStore")}
                </p>
                {context.error && (
                  <button type="button" onClick={context.retry}>
                    {copy("retry")}
                  </button>
                )}
              </div>
            ) : (
              <>
                {!session.lines.length && !busy && (
                  <div className={styles.empty}>
                    <span className={styles.mark}>
                      <BrainCircuit size={27} aria-hidden="true" />
                    </span>
                    <h2>{copy("greeting")}</h2>
                    <p>{copy("intro")}</p>
                    <div
                      className={styles.suggestions}
                      aria-label={copy("suggestionLabel")}
                    >
                      {(["pickup", "contact", "issue"] as const).map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            updateSession(storeId, (current) => ({
                              ...current,
                              draft: copy(key),
                              error: "",
                            }));
                            input.current?.focus();
                          }}
                        >
                          {copy(key)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {session.lines.map((line, index) => {
                  const verified =
                    line.mode === "authorized_order_lookup" ||
                    ([
                      "retrieval",
                      "rag_local",
                      "rag_serverless",
                      "hybrid_rag_llm",
                    ].includes(line.mode) &&
                      line.sourceDetails.length > 0);
                  const sourceKey =
                    sourceModes.has(line.mode) &&
                    (verified ||
                      ["smalltalk", "llm_general"].includes(line.mode))
                      ? (line.mode as ChatCopyKey)
                      : "notVerified";
                  return (
                    <article className={styles.exchange} key={index}>
                      <div className={styles.user}>
                        <strong>{copy("you")}</strong>
                        <p>{line.question}</p>
                      </div>
                      <div className={styles.answer}>
                        <strong>
                          <BrainCircuit size={17} aria-hidden="true" />
                          {copy("assistant")}
                        </strong>
                        <p>{line.answer}</p>
                        <span
                          className={styles.source}
                          data-verified={verified}
                        >
                          {!verified && (
                            <ShieldAlert size={15} aria-hidden="true" />
                          )}
                          {copy(sourceKey)}
                        </span>
                        {line.degraded && (
                          <p className={styles.fallback}>{copy("fallback")}</p>
                        )}
                        {line.sourceDetails.length > 0 && (
                          <details className={styles.sources}>
                            <summary>
                              <BookOpen size={16} aria-hidden="true" />
                              {copy("sources")} ({line.sourceDetails.length})
                            </summary>
                            <ul>
                              {line.sourceDetails.map((source) => (
                                <li key={source.id}>{source.question}</li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </div>
                    </article>
                  );
                })}
                {busy && (
                  <article className={styles.exchange}>
                    <div className={styles.user}>
                      <strong>{copy("you")}</strong>
                      <p>{pending}</p>
                    </div>
                    <p className={styles.waiting} role="status">
                      <LoaderCircle
                        size={18}
                        className={styles.spinner}
                        aria-hidden="true"
                      />
                      {msg("waiting")}
                    </p>
                  </article>
                )}
              </>
            )}
          </div>
          {awayStore === storeId && session.lines.length > 0 && (
            <button
              className={styles.latest}
              type="button"
              onClick={() => {
                nearBottom.current = true;
                setAwayStore("");
                viewport.current?.scrollTo({
                  top: viewport.current.scrollHeight,
                });
                viewport.current?.focus({ preventScroll: true });
              }}
            >
              <ArrowDown size={16} aria-hidden="true" />
              {copy("latest")}
            </button>
          )}
        </div>
        <div className={styles.composer}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <label htmlFor={inputId} className={styles.srOnly}>
              {copy("input")}
            </label>
            <textarea
              ref={input}
              id={inputId}
              value={session.draft}
              rows={1}
              maxLength={1500}
              placeholder={copy("placeholder")}
              autoComplete="off"
              disabled={!available}
              readOnly={busy}
              onChange={(event) => {
                const value = event.target.value;
                updateSession(storeId, (current) => ({
                  ...current,
                  draft: value,
                }));
              }}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  (event.ctrlKey || event.metaKey) &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  void send();
                }
              }}
            />
            <button
              type="submit"
              className={styles.send}
              disabled={!available || busy || !session.draft.trim()}
              aria-label={
                busy
                  ? msg("waiting")
                  : session.error
                    ? copy("retry")
                    : msg("send")
              }
            >
              {busy ? (
                <LoaderCircle
                  size={19}
                  className={styles.spinner}
                  aria-hidden="true"
                />
              ) : (
                <Send size={19} aria-hidden="true" />
              )}
              <span>{session.error ? copy("retry") : msg("send")}</span>
            </button>
          </form>
          <div className={styles.inputHint}>
            <span>{session.draft.length}/1500</span>
            <span className={styles.keyboard}>{copy("keyboard")}</span>
            {available && (
              <Link
                href={staffHref}
                prefetch={false}
                className={styles.staffLink}
              >
                <Headphones size={17} aria-hidden="true" />
                {copy("staff")}
              </Link>
            )}
          </div>
          {session.error && (
            <div className={styles.error} role="alert">
              <p>{session.error}</p>
              <p>{copy("retryHint")}</p>
            </div>
          )}
        </div>
      </section>
    </ShipperShell>
  );
}
