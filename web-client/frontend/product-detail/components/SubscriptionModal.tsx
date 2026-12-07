"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Check, Info, X } from "lucide-react";
import { acquireBodyScrollLock } from "../../shared/body-scroll-lock";
import { StorefrontArt } from "../../shared/components/StorefrontProductCard";
import styles from "./SubscriptionModal.module.css";

type ScheduleValue = "weekly" | "biweekly" | "monthly";

type SubscriptionModalProps = {
  isOpen: boolean;
  productId: string;
  productName: string;
  price: number | null;
  unit?: string | null;
  imageUrl?: string | null;
  quantity?: number;
  onClose: () => void;
  onSubmit: (frequency: string) => Promise<void>;
};

const FREQUENCY_OPTIONS: Array<{
  value: ScheduleValue;
  label: string;
  tag: string;
  description: string;
  daysAhead: number;
}> = [
  {
    value: "weekly",
    label: "Hàng tuần",
    tag: "Phổ biến",
    description: "Nhắc đặt giao đều đặn mỗi 7 ngày",
    daysAhead: 7,
  },
  {
    value: "biweekly",
    label: "Hai tuần một lần",
    tag: "Mỗi 14 ngày",
    description: "Phù hợp thực phẩm dùng vừa trong 2 tuần",
    daysAhead: 14,
  },
  {
    value: "monthly",
    label: "Hàng tháng",
    tag: "Mỗi 30 ngày",
    description: "Tiện lợi cho đồ khô, gạo, gia vị định kỳ",
    daysAhead: 30,
  },
];

function formatVnd(value: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(Math.round(value))}đ`;
}

function getEstimatedNextDateLabel(daysAhead: number): string {
  const next = new Date();
  next.setDate(next.getDate() + daysAhead);
  return new Intl.DateTimeFormat("vi-VN", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(next);
}

export default function SubscriptionModal(props: SubscriptionModalProps) {
  if (!props.isOpen) return null;
  return <SubscriptionModalContent {...props} />;
}

function SubscriptionModalContent({
  productName,
  price,
  unit,
  imageUrl,
  quantity = 1,
  onClose,
  onSubmit,
}: SubscriptionModalProps) {
  const [frequency, setFrequency] = useState<ScheduleValue>("weekly");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    return acquireBodyScrollLock();
  }, []);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !loading) onClose();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose, loading]);

  const activeOption = useMemo(
    () =>
      FREQUENCY_OPTIONS.find((opt) => opt.value === frequency) ??
      FREQUENCY_OPTIONS[0],
    [frequency],
  );

  const estimatedNextDate = useMemo(
    () => getEstimatedNextDateLabel(activeOption.daysAhead),
    [activeOption.daysAhead],
  );

  const handleSubmit = async () => {
    if (loading) return;
    setLoading(true);
    try {
      await onSubmit(frequency);
      onClose();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="subscription-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
    >
      <div className={styles.modal}>
        <header className={styles.header}>
          <div className={styles.headerLeft}>
            <span className={styles.headerIcon} aria-hidden="true">
              <CalendarClock size={18} />
            </span>
            <div>
              <h2 id="subscription-modal-title" className={styles.title}>
                Đặt lịch mua định kỳ
              </h2>
              <p className={styles.subtitle}>
                Tự động nhắc lịch giao để không quên món hay dùng
              </p>
            </div>
          </div>

          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            disabled={loading}
            aria-label="Đóng đặt lịch mua định kỳ"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className={styles.body}>
          <div className={styles.productCard}>
            <div className={styles.productThumb}>
              {imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={imageUrl} alt={productName} />
              ) : (
                <StorefrontArt name={productName} />
              )}
            </div>
            <div className={styles.productInfo}>
              <p className={styles.productName}>{productName}</p>
              {price !== null ? (
                <p className={styles.productMeta}>
                  {formatVnd(price)}
                  {unit ? (
                    <span className={styles.productMetaUnit}> / {unit}</span>
                  ) : null}
                  {quantity > 1 ? (
                    <span className={styles.productMetaUnit}>
                      {" "}
                      · SL đợt này: {quantity}
                    </span>
                  ) : null}
                </p>
              ) : null}
            </div>
          </div>

          <div className={styles.section}>
            <p className={styles.sectionLabel}>Chọn tần suất giao hàng</p>
            <div
              className={styles.optionList}
              role="radiogroup"
              aria-label="Tần suất giao định kỳ"
            >
              {FREQUENCY_OPTIONS.map((option) => {
                const selected = frequency === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`${styles.optionCard} ${
                      selected ? styles.optionCardActive : ""
                    }`}
                    onClick={() => setFrequency(option.value)}
                  >
                    <span
                      className={`${styles.radioDot} ${
                        selected ? styles.radioDotActive : ""
                      }`}
                      aria-hidden="true"
                    >
                      {selected ? <Check size={12} strokeWidth={2.8} /> : null}
                    </span>
                    <span className={styles.optionCopy}>
                      <span className={styles.optionTitleRow}>
                        <span className={styles.optionTitle}>
                          {option.label}
                        </span>
                        <span className={styles.optionTag}>{option.tag}</span>
                      </span>
                      <span className={styles.optionDesc}>
                        {option.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className={styles.previewStrip}>
            <CalendarClock size={16} aria-hidden="true" />
            <span>
              Đợt giao định kỳ kế tiếp dự kiến vào{" "}
              <strong>{estimatedNextDate}</strong>. Hệ thống sẽ nhắc bạn trước
              khi đến hạn trong mục Đơn hàng.
            </span>
          </div>

          <p className={styles.infoNote}>
            <Info size={14} aria-hidden="true" />
            <span>
              Bạn có thể tạm dừng, đổi ngày giao hoặc hủy lịch định kỳ bất cứ
              lúc nào trong trang Quản lý đơn định kỳ. Giá sản phẩm áp dụng theo
              giá bán tại thời điểm giao.
            </span>
          </p>
        </div>

        <footer className={styles.footer}>
          <button
            type="button"
            className={styles.cancelBtn}
            onClick={onClose}
            disabled={loading}
          >
            Hủy
          </button>
          <button
            type="button"
            className={styles.submitBtn}
            onClick={() => void handleSubmit()}
            disabled={loading}
          >
            {loading ? "Đang lưu lịch..." : "Xác nhận đặt lịch"}
          </button>
        </footer>
      </div>
    </div>
  );
}
