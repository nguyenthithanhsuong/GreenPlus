"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, CalendarClock, Tag } from "lucide-react";
import { selectedStoreId, STORE_CHANGE_EVENT } from "@/lib/stores/store-selection";
import StorefrontPageHeader from "../shared/components/StorefrontPageHeader";
import { StorefrontArt } from "../shared/components/StorefrontProductCard";
import styles from "./ActivePromotions.module.css";

type Promotion = {
  id: string;
  scope: string;
  product_id: string;
  product_name: string;
  discount_type: string;
  discount_value: number;
  end_at: string;
  image_url: string | null;
};

function formatDiscount(item: Promotion): string {
  if (item.discount_type === "percentage") {
    return `Giảm ${item.discount_value}%`;
  }
  return `Giảm ${new Intl.NumberFormat("vi-VN").format(item.discount_value)}đ`;
}

function formatExpiryDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export default function ActivePromotions() {
  const [items, setItems] = useState<Promotion[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const requestRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const store = selectedStoreId();
    if (!store) {
      setError("Vui lòng chọn cửa hàng để xem các ưu đãi đang áp dụng.");
      setItems([]);
      setLoading(false);
      requestRef.current = null;
      return;
    }
    setLoading(true);
    try {
      const response = await fetch(`/api/promotions?storeId=${encodeURIComponent(store)}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(result.error ?? "Không tải được danh sách ưu đãi.");
      setItems(Array.isArray(result.items) ? result.items : []);
      setError("");
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "Không tải được dữ liệu ưu đãi.");
      }
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
    window.addEventListener(STORE_CHANGE_EVENT, load);
    return () => {
      window.removeEventListener(STORE_CHANGE_EVENT, load);
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, [load]);

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <StorefrontPageHeader
          title="Ưu đãi đang áp dụng"
          description="Các chương trình giảm giá hiện có tại cửa hàng bạn chọn."
          backHref="/dashboard"
          backLabel="Quay lại Trang chủ"
        />

        <main className={styles.main}>
          <div className={styles.metaBar}>
            <h2 className={styles.metaHeading}>Sản phẩm khuyến mãi</h2>
            {!loading && !error && (
              <span className={styles.countBadge}>
                <Tag size={14} aria-hidden="true" />
                {items.length} ưu đãi
              </span>
            )}
          </div>

          {loading && (
            <div className={styles.grid} aria-busy="true" aria-label="Đang tải ưu đãi">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div key={idx} className={styles.skeletonCard}>
                  <div className={`${styles.skeletonMedia} ${styles.shimmer}`} />
                  <div className={`${styles.skeletonLine} ${styles.shimmer}`} />
                  <div className={`${styles.skeletonLine} ${styles.skeletonShort} ${styles.shimmer}`} />
                </div>
              ))}
            </div>
          )}

          {!loading && error ? (
            <p role="alert" className={`${styles.stateBox} ${styles.errorBox}`}>
              {error}
            </p>
          ) : null}

          {!loading && !error && items.length === 0 ? (
            <p className={styles.stateBox}>
              Hiện chưa có chương trình khuyến mãi nào tại cửa hàng bạn đã chọn.
            </p>
          ) : null}

          {!loading && !error && items.length > 0 && (
            <div className={styles.grid}>
              {items.map((item) => {
                const expiry = formatExpiryDate(item.end_at);
                return (
                  <Link
                    key={item.id}
                    href={`/product-detail/${encodeURIComponent(item.product_id)}?backTo=${encodeURIComponent("/ai/promotions")}`}
                    className={styles.card}
                  >
                    <div className={styles.media}>
                      <StorefrontArt name={item.product_name} imageUrl={item.image_url} />
                      <span className={styles.discountBadge}>
                        <Tag size={13} aria-hidden="true" />
                        {formatDiscount(item)}
                      </span>
                    </div>
                    <div className={styles.body}>
                      <h3 className={styles.productName}>{item.product_name}</h3>
                      {expiry && (
                        <p className={styles.expiry}>
                          <CalendarClock size={14} aria-hidden="true" />
                          <span>Áp dụng đến {expiry}</span>
                        </p>
                      )}
                      <span className={styles.cta}>
                        Xem sản phẩm <ArrowRight size={15} aria-hidden="true" />
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
