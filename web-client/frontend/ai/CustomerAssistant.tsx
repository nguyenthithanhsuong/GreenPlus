"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MessageCircle, X } from "lucide-react";
import styles from "./CustomerAssistant.module.css";

const Chat = dynamic(() => import("./AiChat"), {
  loading: () => <p className={styles.loading} role="status">Đang mở trợ lý…</p>,
});

export default function CustomerAssistant() {
  const pathname = usePathname();
  const widgetRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [hasOpened, setHasOpened] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const hidden = pathname === "/" || pathname === "/login" || pathname === "/register"
    || pathname === "/ai/chat" || pathname === "/install";
  const hideLauncherOnMobile =
    pathname === "/cart" ||
    pathname.startsWith("/product-detail/") ||
    pathname.startsWith("/orders") ||
    pathname.startsWith("/subscriptions") ||
    pathname.startsWith("/profile/") ||
    pathname.startsWith("/green-creators") ||
    pathname === "/green-upload" ||
    pathname.startsWith("/complaints") ||
    pathname.startsWith("/payment") ||
    pathname.startsWith("/group-purchase");

  // Close on navigation (including chat shortcuts), without losing a draft on
  // ordinary close/reopen. Leaving for authentication unmounts the chat.
  useEffect(() => {
    const dialog = dialogRef.current;
    return () => dialog?.close();
  }, [pathname]);

  useEffect(() => {
    if (hidden) return;
    let prompt: Element | null = null;
    const resize = new ResizeObserver(() => position());
    const position = () => {
      const next = document.querySelector("[data-gp-pwa-prompt]");
      if (next !== prompt) {
        resize.disconnect();
        prompt = next;
        if (prompt) resize.observe(prompt);
      }
      const top = prompt?.getBoundingClientRect().top;
      const widget = widgetRef.current;
      widget?.style.setProperty("--assistant-prompt-bottom", `${top == null ? 0 : window.innerHeight - top + 12}px`);
      const viewport = window.visualViewport;
      widget?.style.setProperty("--assistant-viewport-height", `${viewport?.height ?? window.innerHeight}px`);
      widget?.style.setProperty("--assistant-viewport-top", `${viewport?.offsetTop ?? 0}px`);
    };
    const mutations = new MutationObserver(position);
    mutations.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", position);
    window.visualViewport?.addEventListener("resize", position);
    window.visualViewport?.addEventListener("scroll", position);
    position();
    return () => {
      resize.disconnect();
      mutations.disconnect();
      window.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("scroll", position);
    };
  }, [hidden]);

  if (hidden) return null;

  return (
    <div
      ref={widgetRef}
      className={`${styles.widget}${hideLauncherOnMobile ? ` ${styles.hideOnMobile}` : ""}`}
      data-gp-assistant
    >
      <button
        ref={triggerRef}
        type="button"
        className={styles.launcher}
        aria-label="Mở Trợ lý GreenPlus"
        aria-haspopup="dialog"
        aria-expanded={expanded}
        aria-controls="greenplus-assistant"
        onClick={() => {
          setHasOpened(true);
          dialogRef.current?.showModal();
          setExpanded(true);
        }}
      >
        <MessageCircle size={24} aria-hidden="true" />
        <span className={styles.launcherLabel}>Trợ lý GreenPlus</span>
      </button>
      <dialog
        ref={dialogRef}
        id="greenplus-assistant"
        className={styles.dialog}
        aria-labelledby="greenplus-assistant-title"
        onClose={() => {
          setExpanded(false);
          triggerRef.current?.focus({ preventScroll: true });
        }}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const rect = event.currentTarget.getBoundingClientRect();
          if (event.clientX < rect.left || event.clientX > rect.right
            || event.clientY < rect.top || event.clientY > rect.bottom) {
            event.currentTarget.close();
          }
        }}
      >
        <header className={styles.header}>
          <div className={styles.identity}>
            <MessageCircle size={24} aria-hidden="true" />
            <div>
              <h2 id="greenplus-assistant-title">Trợ lý GreenPlus</h2>
              <p>Hỗ trợ bạn trong lúc mua sắm</p>
            </div>
          </div>
          <button type="button" autoFocus className={styles.close} aria-label="Đóng trợ lý"
            onClick={() => dialogRef.current?.close()}>
            <X size={22} aria-hidden="true" />
          </button>
        </header>
        <div className={styles.content}>{hasOpened && <Chat embedded />}</div>
      </dialog>
    </div>
  );
}
