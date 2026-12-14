"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  BrainCircuit,
  ChefHat,
  Headphones,
  MessageCircle,
  Send,
  Tag,
} from "lucide-react";
import NavigationBar from "../dashboard/components/NavigationBar";
import StorefrontPageHeader from "../shared/components/StorefrontPageHeader";
import CustomerSupportLink from "../shared/components/CustomerSupportLink";
import StoreSelector from "../stores/StoreSelector";
import typography from "./AiChat.module.css";
import {
  selectedStoreId,
  STORE_CHANGE_EVENT,
} from "@/lib/stores/store-selection";
import { chatMsg } from "../../../packages/ai-core/MSG.mjs";

type ChatLine = {
  role: "user" | "assistant";
  text: string;
  source?: string;
  confidence?: number;
  sourceDetails?: { id: string; question: string }[];
  degraded?: boolean;
};

function answerSource(mode: string | undefined, locale: "vi" | "en") {
  if (
    mode === "rag_serverless" ||
    mode === "rag_local" ||
    mode === "authorized_order_lookup"
  ) {
    return chatMsg(locale, mode);
  }
  if (mode === "hybrid_rag_llm") return chatMsg(locale, "hybrid_rag_llm");
  if (mode === "retrieval") return chatMsg(locale, "retrieval");
  if (mode === "smalltalk" || mode === "llm_general") {
    return chatMsg(locale, "smalltalk");
  }
  return mode ? chatMsg(locale, "notVerified") : null;
}

export default function CustomerAiChat({
  embedded = false,
}: {
  embedded?: boolean;
}) {
  const [question, setQuestion] = useState("");
  const [level, setLevel] = useState<"low" | "medium" | "high">("low");
  const [locale, setLocale] = useState<"vi" | "en">("vi");
  const msg = (key: Parameters<typeof chatMsg>[1]) => chatMsg(locale, key);
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [conversationId, setConversationId] = useState("");
  const [loading, setLoading] = useState(false);
  const [pendingText, setPendingText] = useState("");
  const [error, setError] = useState("");
  const storeEpoch = useRef(0);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reset = () => {
      storeEpoch.current++;
      setConversationId("");
      setPendingText("");
      setLines([]);
      setError("");
    };
    window.addEventListener(STORE_CHANGE_EVENT, reset);
    return () => window.removeEventListener(STORE_CHANGE_EVENT, reset);
  }, []);

  useEffect(() => {
    const node = chatScrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [lines, loading]);

  const send = async () => {
    const text = question.trim();
    if (!text || loading) return;
    const requestStore = selectedStoreId();
    if (!requestStore) {
      setError(msg("needStore"));
      return;
    }
    const requestEpoch = storeEpoch.current;
    setLoading(true);
    setPendingText(text);
    setError("");
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: text,
          storeId: requestStore,
          conversationId: conversationId || undefined,
          level,
          locale,
        }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error ?? "Không gửi được câu hỏi");
      if (
        storeEpoch.current !== requestEpoch ||
        selectedStoreId() !== requestStore
      ) {
        return;
      }
      setConversationId(result.conversationId);
      setLines((current) => [
        ...current,
        { role: "user", text },
        {
          role: "assistant",
          text: result.answer,
          source: result.mode,
          confidence: result.confidence,
          sourceDetails: result.sourceDetails,
          degraded: result.degraded,
        },
      ]);
      setQuestion("");
    } catch (reason) {
      if (storeEpoch.current === requestEpoch) {
        setError(reason instanceof Error ? reason.message : msg("error"));
      }
    } finally {
      setLoading(false);
      setPendingText("");
    }
  };

  const chatCore = (
    <main
      aria-label="Trò chuyện cùng trợ lý GreenPlus"
      className={
        embedded
          ? "flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--gp-surface)] text-[var(--gp-on-surface)]"
          : "flex min-h-[540px] flex-1 flex-col overflow-hidden rounded-[var(--gp-radius-card)] border border-[var(--gp-outline)] bg-[var(--gp-surface)] text-[var(--gp-on-surface)] lg:h-[calc(100dvh-230px)]"
      }
    >
      <div className="shrink-0 border-b border-[var(--gp-outline)] bg-[var(--gp-surface)] px-4 py-3">
        {embedded ? (
          <div className="mb-3 rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)]">
            <StoreSelector />
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2.5 text-xs" style={{ fontSize: "var(--gp-customer-type-size-12)" }}>
          <label className="font-semibold text-[var(--gp-muted-text)]" style={{ fontWeight: "var(--gp-customer-type-label-weight)" }}>
            {msg("level")}
            <select
              aria-label={msg("level")}
              value={level}
              disabled={loading}
              onChange={(e) => setLevel(e.target.value as typeof level)}
              className="mt-1 w-full rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] px-2.5 py-2 text-[13px] font-medium text-[var(--gp-on-surface)] outline-none focus:border-[var(--gp-accent-ring)]" style={{ fontSize: "var(--gp-customer-type-size-13)", fontWeight: "var(--gp-customer-type-weight-500)" }}
            >
              <option value="low">{msg("low")}</option>
              <option value="medium">{msg("medium")}</option>
              <option value="high">{msg("high")}</option>
            </select>
          </label>
          <label className="font-semibold text-[var(--gp-muted-text)]" style={{ fontWeight: "var(--gp-customer-type-label-weight)" }}>
            {msg("language")}
            <select
              aria-label={msg("language")}
              value={locale}
              disabled={loading}
              onChange={(e) => setLocale(e.target.value as typeof locale)}
              className="mt-1 w-full rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] px-2.5 py-2 text-[13px] font-medium text-[var(--gp-on-surface)] outline-none focus:border-[var(--gp-accent-ring)]" style={{ fontSize: "var(--gp-customer-type-size-13)", fontWeight: "var(--gp-customer-type-weight-500)" }}
            >
              <option value="vi">Tiếng Việt</option>
              <option value="en">English</option>
            </select>
          </label>
        </div>

        {level === "high" ? (
          <p className="mt-2.5 rounded-lg bg-[var(--gp-warning-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--gp-warning)]" style={{ fontSize: "var(--gp-customer-type-size-12)", fontWeight: "var(--gp-customer-type-weight-500)" }}>
            {msg("privacy")} {msg("highUnverified")}
          </p>
        ) : null}
      </div>

      <div
        ref={chatScrollRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4"
        role="log"
        aria-label="Nội dung hội thoại"
        aria-live="polite"
        aria-relevant="additions"
      >
        {lines.length === 0 && !loading ? (
          <div className="flex min-h-full flex-col items-center justify-center py-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--gp-accent-soft)] text-[var(--gp-accent-text)]">
              <BrainCircuit size={28} aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-[var(--gp-on-surface)]" style={{ fontSize: "var(--gp-customer-type-ai-chat-greeting-size)", fontWeight: "var(--gp-customer-type-heading-weight)" }}>
              Xin chào! Mình có thể giúp gì?
            </h2>
            <p className="mt-1.5 max-w-[360px] text-sm leading-6 text-[var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-size-14)" }}>
              {msg("intro")}
            </p>
            <div className="mt-6 grid w-full max-w-[440px] grid-cols-2 gap-2.5 text-left text-sm font-semibold" style={{ fontSize: "var(--gp-customer-type-size-14)", fontWeight: "var(--gp-customer-type-label-weight)" }}>
              <Link
                href="/ai/recipes"
                className="flex items-center gap-2 rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-accent-soft)] p-3 text-[var(--gp-accent-text)] transition hover:border-[var(--gp-accent-ring)]"
              >
                <ChefHat size={17} aria-hidden="true" />
                <span>Gợi ý thực đơn</span>
              </Link>
              <Link
                href="/ai/promotions"
                className="flex items-center gap-2 rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-accent-soft)] p-3 text-[var(--gp-accent-text)] transition hover:border-[var(--gp-accent-ring)]"
              >
                <Tag size={17} aria-hidden="true" />
                <span>Ưu đãi đang có</span>
              </Link>
              <CustomerSupportLink
                href="/support"
                className="flex items-center gap-2 rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] p-3 text-[var(--gp-on-surface)] transition hover:border-[var(--gp-accent-ring)]"
              >
                <Headphones size={17} aria-hidden="true" />
                <span>Liên lạc cửa hàng</span>
              </CustomerSupportLink>
              <Link
                href="/profile/help"
                className="flex items-center gap-2 rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] p-3 text-[var(--gp-on-surface)] transition hover:border-[var(--gp-accent-ring)]"
              >
                <MessageCircle size={17} aria-hidden="true" />
                <span>Trợ giúp</span>
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-4 py-5">
            {lines.map((line, index) => (
              <div
                key={index}
                className={`flex ${line.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-6 ${
                    line.role === "user"
                      ? "rounded-br-md bg-[var(--gp-primary)] text-[var(--gp-on-primary)]"
                      : "rounded-bl-md border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] text-[var(--gp-on-surface)]"
                  }`} style={{ fontSize: "var(--gp-customer-type-size-14)" }}
                >
                  <p className="whitespace-pre-wrap break-words">{line.text}</p>
                  {line.role === "assistant" &&
                  answerSource(line.source, locale) ? (
                    <p className="mt-2 text-xs font-medium text-[var(--gp-accent-text)]" style={{ fontSize: "var(--gp-customer-type-size-12)", fontWeight: "var(--gp-customer-type-weight-500)" }}>
                      {answerSource(line.source, locale)}
                    </p>
                  ) : null}
                  {line.degraded ? (
                    <p className="mt-1 text-xs text-[var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-size-12)" }}>
                      {msg("degraded")}
                    </p>
                  ) : null}
                  {line.sourceDetails?.length ? (
                    <div className="mt-2 border-t border-[var(--gp-outline)] pt-2 text-xs text-[var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-size-12)" }}>
                      <strong className="text-[var(--gp-on-surface)]">
                        {msg("sources")}
                      </strong>
                      {line.sourceDetails.map((s) => (
                        <p key={s.id} className="mt-0.5">
                          {s.question}
                        </p>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ))}

            {loading && pendingText ? (
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-md bg-[var(--gp-primary)] px-4 py-3 text-sm leading-6 text-[var(--gp-on-primary)]" style={{ fontSize: "var(--gp-customer-type-size-14)" }}>
                  <p className="whitespace-pre-wrap break-words">
                    {pendingText}
                  </p>
                </div>
              </div>
            ) : null}

            {loading ? (
              <p
                role="status"
                className="w-fit rounded-2xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] px-4 py-3 text-sm text-[var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-size-14)" }}
              >
                {msg("waiting")}
              </p>
            ) : null}
          </div>
        )}
      </div>

      <div
        className="shrink-0 border-t border-[var(--gp-outline)] bg-[var(--gp-surface)] px-4 pt-3"
        style={{
          paddingBottom: embedded
            ? "calc(12px + env(safe-area-inset-bottom, 0px))"
            : "14px",
        }}
      >
        {error ? (
          <p
            role="alert"
            className="mb-3 rounded-xl border border-[var(--gp-danger)] bg-[var(--gp-danger-soft)] px-3 py-2 text-sm font-medium text-[var(--gp-danger)]" style={{ fontSize: "var(--gp-customer-type-size-14)", fontWeight: "var(--gp-customer-type-weight-500)" }}
          >
            {error}
          </p>
        ) : null}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
          className="flex items-center gap-2"
        >
          <label htmlFor="greenplus-ai-question" className="sr-only">
            Nhập câu hỏi cho trợ lý
          </label>
          <input
            id="greenplus-ai-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            maxLength={1500}
            autoComplete="off"
            placeholder={msg("placeholder")}
            className="min-h-12 min-w-0 flex-1 rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] px-4 text-sm text-[var(--gp-on-surface)] outline-none transition-colors placeholder:text-[var(--gp-muted-text)] focus:border-[var(--gp-accent-ring)] focus:bg-[var(--gp-surface)]" style={{ fontSize: "var(--gp-customer-type-size-14)" }}
          />
          <button
            type="submit"
            aria-label={msg("send")}
            disabled={loading || !question.trim()}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--gp-primary)] text-[var(--gp-on-primary)] transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gp-accent-ring)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Send size={18} aria-hidden="true" />
          </button>
        </form>
        <p className="mt-2 text-center text-[11px] text-[var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-size-11)" }}>
          {msg("notice")}
        </p>
      </div>
    </main>
  );

  if (embedded) {
    return <div className="gp-ai-chat-embedded">{chatCore}</div>;
  }

  return (
    <div className={`${typography.page} min-h-dvh bg-[var(--gp-canvas)] text-[var(--gp-on-surface)]`}>
      <div className="mx-auto flex min-h-dvh max-w-[var(--gp-shell-max-width)] flex-col">
        <StorefrontPageHeader
          title="Trợ lý GreenPlus"
          description="Hỗ trợ mua sắm, tìm kiếm sản phẩm và giải đáp thắc mắc."
          backHref="/dashboard"
          backLabel="Quay lại Trang chủ"
        />
        <div className="flex flex-1 flex-col px-[var(--gp-screen-content-padding)] pb-28 pt-5 lg:pb-10">
          {chatCore}
        </div>
        <NavigationBar />
      </div>
    </div>
  );
}
