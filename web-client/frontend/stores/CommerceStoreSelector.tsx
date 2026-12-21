"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, MapPin, Package, ShoppingCart, X } from "lucide-react";
import { commerceHref, selectCommerceStore } from "@/lib/stores/commerce-selection";
import { acquireBodyScrollLock } from "../shared/body-scroll-lock";
import { useCurrentStore } from "./useCurrentStore";
import styles from "./CommerceStoreSelector.module.css";

export default function CommerceStoreSelector() {
  const { scope, storeId, userId, options, stores, summary, loading, href } = useCurrentStore();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [rowIds, setRowIds] = useState<string[]>([]);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const title = scope === "orders" ? "Đơn hàng tại" : "Giỏ hàng tại";
  const selected = stores.data?.find(store => store.store_id === storeId);
  const activity = new Map(summary.data?.stores.map(item => [item.storeId, item]));
  // Keep the rows under the user's finger stable during background refreshes.
  const rows = rowIds.length ? rowIds.map(id => options.find(store => store.store_id === id)).filter(store => store !== undefined) : options;

  useEffect(() => {
    if (!open) return;
    const release = acquireBodyScrollLock();
    const triggerElement = trigger.current;
    dialog.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
      if (event.key !== "Tab") return;
      const nodes = dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], [tabindex="0"]');
      if (!nodes?.length) return;
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => { release(); document.removeEventListener("keydown", keydown); triggerElement?.focus(); };
  }, [open]);

  function show() {
    setRowIds(options.map(store => store.store_id));
    setOpen(true);
  }
  function choose(id: string) {
    if (!scope || !userId) return;
    setOpen(false);
    if (id === storeId) return;
    selectCommerceStore(userId, scope, id);
    // An entity belongs to one store. Switching returns to that store's list.
    const pathname = new URL(href, "https://customer.local").pathname;
    const root = scope === "orders" ? "/orders" : "/cart";
    if (pathname !== root || href.includes("storeId=")) router.push(commerceHref(root, id, scope));
  }

  return <>
    <button ref={trigger} type="button" className={styles.trigger} onClick={show}
      aria-haspopup="dialog" aria-expanded={open} aria-label={`${title}: ${selected?.name ?? "Chọn cửa hàng"}`}>
      <MapPin size={18} aria-hidden="true" />
      <span className={styles.triggerText}><span className={styles.caption}>{title}</span>
        <span className={styles.name}>{loading ? "Đang tải…" : selected?.name ?? "Chọn cửa hàng"}</span></span>
      <ChevronDown size={15} aria-hidden="true" />
    </button>
    {open && createPortal(<div className={styles.overlay} onClick={event => { if (event.target === event.currentTarget) setOpen(false); }}>
      <div ref={dialog} className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="commerce-store-title" tabIndex={-1}>
        <div className={styles.heading}><div><h2 id="commerce-store-title">{scope === "orders" ? "Chọn cửa hàng xem đơn" : "Chọn giỏ hàng"}</h2>
          <p>Các cửa hàng có giỏ hàng hoặc lịch sử đặt hàng của bạn.</p></div>
          <button type="button" className={styles.close} onClick={() => setOpen(false)} aria-label="Đóng"><X size={20} /></button></div>
        <div className={styles.list}>
          {(stores.isError || summary.isError) && <div className={styles.notice} role="status">
            {summary.data ? "Chưa cập nhật được số lượng mới nhất." : "Chưa tải được hoạt động. Tạm hiển thị các cửa hàng hiện có."}
            <button type="button" onClick={() => { void stores.refetch(); void summary.refetch(); }}>Thử lại</button>
          </div>}
          {loading ? <p className={styles.empty} role="status">Đang tải cửa hàng của bạn…</p> : rows.length ? rows.map(store => {
            const counts = activity.get(store.store_id);
            const known = Boolean(summary.data);
            const orders = known ? counts?.activeOrderCount ?? 0 : null;
            const cart = known ? counts?.cartItemCount ?? 0 : null;
            return <button key={store.store_id} type="button" className={`${styles.row} ${store.store_id === storeId ? styles.selected : ""}`}
              onClick={() => choose(store.store_id)} aria-pressed={store.store_id === storeId}>
              <span className={styles.rowTop}><span className={styles.rowName}>{store.name}</span>{store.store_id === storeId && <Check size={18} aria-label="Đang chọn" />}</span>
              {store.address && <span className={styles.address}>{store.address}</span>}
              <span className={styles.badges}>
                <span className={`${styles.badge} ${orders ? styles.ordersBadge : ""}`}><Package size={13} aria-hidden="true" />{orders ?? "—"} đơn đang xử lý</span>
                <span className={`${styles.badge} ${cart ? styles.cartBadge : ""}`}><ShoppingCart size={13} aria-hidden="true" />{cart ?? "—"} mặt hàng trong giỏ</span>
              </span>
            </button>;
          }) : <div className={styles.empty}>Bạn chưa có giỏ hàng hoặc lịch sử đặt hàng.<br /><Link href="/dashboard" onClick={() => setOpen(false)}>Khám phá sản phẩm</Link></div>}
        </div>
        <p className={styles.footer}>Lựa chọn này chỉ dùng cho {scope === "orders" ? "đơn hàng" : "giỏ hàng"}. Cửa hàng mua sắm của bạn được giữ nguyên.</p>
      </div>
    </div>, document.body)}
  </>;
}
