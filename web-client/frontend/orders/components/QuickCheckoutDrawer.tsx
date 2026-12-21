"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  ChevronRight,
  MapPin,
  Plus,
  RefreshCw,
  Tag,
  X,
  Zap,
} from "lucide-react";
import {
  clearCheckoutIdempotencyKey,
  getCheckoutIdempotencyKey,
} from "@/lib/orders/checkout-idempotency";
import { useAuthStore } from "@/lib/stores/authStore";
import { useCartUiStore } from "@/lib/stores/cartUiStore";
import {
  useQuickCheckoutStore,
  type QuickCheckoutItem,
} from "@/lib/stores/quickCheckoutStore";
import { storeFetch as fetchAtStore } from "@/lib/stores/store-fetch";
import { commerceHref } from "@/lib/stores/commerce-selection";
import AddressPickerModal from "../../addresses/AddressPickerModal";
import CustomerReadFeedback from "../../shared/components/CustomerReadFeedback";
import { useCustomerAddresses } from "../../addresses/useCustomerAddresses";
import { acquireBodyScrollLock } from "../../shared/body-scroll-lock";
import { StorefrontArt } from "../../shared/components/StorefrontProductCard";
import styles from "./QuickCheckoutDrawer.module.css";

function formatPrice(value: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(Math.round(value))}đ`;
}

export default function QuickCheckoutDrawer() {
  const sessionId = useAuthStore((state) => state.session?.session_id ?? "");
  const item = useQuickCheckoutStore((state) => state.item);
  const closeQuickCheckout = useQuickCheckoutStore(
    (state) => state.closeQuickCheckout,
  );

  if (!item) return null;

  return (
    <QuickCheckoutDrawerContent
      key={`${sessionId}-${item.storeId}-${item.productId}-${item.initialQuantity ?? 1}`}
      item={item}
      onClose={closeQuickCheckout}
    />
  );
}

function QuickCheckoutDrawerContent({
  item,
  onClose,
}: {
  item: QuickCheckoutItem;
  onClose: () => void;
}) {
  const router = useRouter();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const storeId = item.storeId ?? null;
  const storeFetch = useCallback((input: string, init: RequestInit = {}) => fetchAtStore(input, init, storeId), [storeId]);
  const showToast = useCartUiStore((state) => state.showToast);

  const safeMax = Math.max(1, item.maxQuantity || 1);
  const [quantity, setQuantity] = useState(
    Math.min(Math.max(1, item.initialQuantity ?? 1), safeMax),
  );
  const [orderNote, setOrderNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { addresses: savedAddresses, ready: addressesReady, error: addressLoadError, fetching: addressesFetching, refetch: refetchAddresses } = useCustomerAddresses();
  const addressStatusLabel = addressLoadError ? "Chưa tải được địa chỉ" : "Đang tải địa chỉ...";
  const [addressChoice, setAddressChoice] = useState<{
    userId: string;
    id: string;
  }>({ userId: "", id: "" });
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [addressModalMode, setAddressModalMode] = useState<"list" | "create">(
    "list",
  );
  const [quoteRetryTick, setQuoteRetryTick] = useState(0);

  const activeUser = user?.user_id ?? "";
  const chosenAddressId = addressChoice.userId === activeUser ? addressChoice.id : "";
  const activeAddress =
    chosenAddressId === "profile"
      ? undefined
      : savedAddresses.find((a) => a.id === chosenAddressId) ||
        savedAddresses.find((a) => a.is_default) ||
        (user?.address?.trim() ? undefined : savedAddresses[0]);
  const activeDeliveryAddress = (
    activeAddress?.address ??
    user?.address ??
    ""
  ).trim();
  const hasDeliveryAddress = activeDeliveryAddress.length > 0;

  // Lock body scroll safely with ref-counting (never corrupted by stacked AddressPickerModal)
  useEffect(() => {
    return acquireBodyScrollLock();
  }, []);

  // Support Escape key
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !addressModalOpen) onClose();
    }
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose, addressModalOpen]);

  const shippingQuoteKey = JSON.stringify([
    storeId,
    activeUser,
    activeDeliveryAddress,
    activeAddress?.id,
    activeAddress?.latitude,
    activeAddress?.longitude,
    isAuthenticated,
    addressesReady,
    quoteRetryTick,
    item.productId,quantity,
  ]);

  const [shippingState, setShippingState] = useState<{
    key: string;
    quote: {
      fee: number;
      subtotal:number;
      total:number;
      distanceKm: number | null;
      distanceKind: string;
    } | null;
    error: string | null;
  }>({ key: "", quote: null, error: null });

  const shippingQuote =
    addressesReady && shippingState.key === shippingQuoteKey ? shippingState.quote : null;
  const shippingQuoteError =
    shippingState.key === shippingQuoteKey ? shippingState.error : null;
  const shippingQuoteLoading =
    Boolean(storeId && isAuthenticated) &&
    (!addressesReady || (hasDeliveryAddress && shippingState.key !== shippingQuoteKey));
  const deliveryFee = shippingQuote?.fee ?? 0;

  useEffect(() => {
    if (!storeId || !activeDeliveryAddress || !isAuthenticated || !addressesReady) return;
    const controller = new AbortController();
    storeFetch("/api/shipping/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        storeId,
        deliveryAddress: activeDeliveryAddress,
        deliveryAddressId: activeAddress?.id,
        productId:item.productId,quantity,
      }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = (await response.json()) as {
          fee?: number;
          subtotal?:number;
          total?:number;
          distanceKm?: number | null;
          distanceKind?: string;
          error?: string;
        };
        if (
          !response.ok ||
          typeof result.fee !== "number" ||
          !Number.isFinite(result.fee) ||
          result.fee < 0 ||
          typeof result.subtotal!=="number"||!Number.isFinite(result.subtotal)||result.subtotal<0||
          typeof result.total!=="number"||!Number.isFinite(result.total)||Math.abs(result.total-result.subtotal-result.fee)>0.005||
          typeof result.distanceKm !== "number" ||
          !Number.isFinite(result.distanceKm) ||
          result.distanceKm < 0 ||
          result.distanceKind !== "road_route"
        ) {
          throw new Error(
            result.error || "Không thể tính phí giao hàng cho địa chỉ này.",
          );
        }
        return {
          fee: result.fee,
          subtotal:result.subtotal,
          total:result.total,
          distanceKm: result.distanceKm,
          distanceKind: result.distanceKind,
        };
      })
      .then((quote) => {
        if (!controller.signal.aborted) {
          setShippingState({ key: shippingQuoteKey, quote, error: null });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setShippingState({
            key: shippingQuoteKey,
            quote: null,
            error:
              err instanceof Error
                ? err.message
                : "Không thể tính phí giao hàng.",
          });
        }
      });
    return () => controller.abort();
  }, [
    storeId,
    storeFetch,
    activeDeliveryAddress,
    activeAddress?.id,
    isAuthenticated,
    addressesReady,
    shippingQuoteKey,
    item.productId,quantity,
  ]);

  const pricing = useMemo(() => {
    const subtotal = shippingQuote?.subtotal??item.unitPrice * quantity;
    const origUnit =
      item.originalPrice && item.originalPrice > item.unitPrice
        ? item.originalPrice
        : item.unitPrice;
    const originalTotal = origUnit * quantity;
    const discountTotal = Math.max(0, originalTotal - subtotal);
    return { subtotal, originalTotal, discountTotal };
  }, [item.unitPrice, item.originalPrice, quantity,shippingQuote]);

  const inFlight = useRef(false);

  const handleConfirmOrder = async () => {
    if (inFlight.current || saving) return;
    if (!isAuthenticated || !user?.user_id) {
      onClose();
      router.push("/login");
      return;
    }
    if (!storeId) {
      setError("Vui lòng chọn cửa hàng trước khi đặt hàng.");
      return;
    }
    if (!addressesReady) return;
    if (!hasDeliveryAddress) {
      setAddressModalMode("create");
      setAddressModalOpen(true);
      return;
    }
    if (!shippingQuote) {
      setError(
        shippingQuoteError ||
          "Đang tính phí giao hàng. Vui lòng chờ giây lát hoặc đổi địa chỉ.",
      );
      return;
    }

    const checkoutContext = {
      userId: user.user_id,
      storeId,
      cartId: `buy-now:${item.productId}`,
      items: [
        {
          cart_item_id: item.productId,
          quantity,
          note: orderNote.trim(),
        },
      ],
      deliveryAddress: activeDeliveryAddress,
      deliveryAddressId: activeAddress?.id,
      deliveryFee,
      paymentMethod: "cod",
    };

    const idempotencyKey = getCheckoutIdempotencyKey(checkoutContext);
    inFlight.current = true;
    setSaving(true);
    setError(null);

    let confirmed = false;
    try {
      const response = await storeFetch("/api/orders/buy-now", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          userId: user.user_id,
          storeId,
          productId: item.productId,
          quantity,
          deliveryAddress: activeDeliveryAddress,
          deliveryAddressId: activeAddress?.id,
          idempotencyKey,
          expectedTotal:shippingQuote.total,
          note: orderNote.trim() || undefined,
          paymentMethod: "cod",
        }),
      });

      const data = (await response.json()) as {
        order_id?: string;
        error?: string;
      };
      if (!response.ok || !data.order_id) {
        if(response.status===409)setQuoteRetryTick(tick=>tick+1);
        throw new Error(data.error || "Không thể đặt hàng ngay lúc này.");
      }

      clearCheckoutIdempotencyKey(checkoutContext);
      confirmed = true;
      showToast({
        tone: "success",
        title: "Đặt hàng thành công!",
        description: `Đơn #${data.order_id.slice(0, 8).toUpperCase()} đã được tạo. Giỏ hàng hiện tại của bạn vẫn giữ nguyên.`,
        imageUrl: item.imageUrl,
      });
      onClose();
      router.push(commerceHref(`/orders/${data.order_id}`, storeId, "orders"));
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Không thể đặt hàng ngay lúc này.";
      setError(msg);
      showToast({
        tone: "error",
        title: "Đặt hàng chưa thành công",
        description: msg,
      });
    } finally {
      inFlight.current = confirmed;
      setSaving(false);
    }
  };

  const canSubmit = Boolean(
    !saving &&
      isAuthenticated &&
      storeId &&
      hasDeliveryAddress &&
      shippingQuote,
  );

  const ctaLabel = saving
    ? "Đang tạo đơn hàng..."
    : !addressesReady
      ? addressStatusLabel
      : !hasDeliveryAddress
        ? "Thêm địa chỉ để đặt hàng"
        : shippingQuoteLoading
          ? "Đang tính phí giao hàng..."
          : !shippingQuote
            ? "Chưa tính được phí giao hàng"
            : `Đặt hàng ngay · ${formatPrice(pricing.subtotal + deliveryFee)}`;

  return (
    <>
      <div
        className={styles.backdrop}
        role="dialog"
        aria-modal="true"
        aria-label="Mua ngay sản phẩm"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && !addressModalOpen) onClose();
        }}
      >
        <div className={styles.drawer}>
          <header className={styles.header}>
            <div className={styles.headerLeft}>
              <span className={styles.headerBadge} aria-hidden="true">
                <Zap size={17} />
              </span>
              <div>
                <h2 className={styles.title}>Mua nhanh sản phẩm</h2>
                <p className={styles.subtitle}>
                  Đặt riêng món này · Không ảnh hưởng giỏ hàng hiện tại của bạn
                </p>
              </div>
            </div>

            <button
              type="button"
              className={styles.closeBtn}
              aria-label="Đóng"
              onClick={onClose}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>

          <div className={styles.body}>
            {addressLoadError ? <CustomerReadFeedback error message={savedAddresses.length ? "Chưa cập nhật được sổ địa chỉ. Các địa chỉ đã tải vẫn được giữ lại." : "Không tải được sổ địa chỉ."} pending={addressesFetching} onRetry={() => void refetchAddresses()} /> : null}
            {error ? (
              <p className={styles.errorBox} role="alert">
                {error}
              </p>
            ) : null}

            <div className={styles.modalGrid}>
              {/* Cột trái: Sản phẩm + Số lượng + Ghi chú + COD */}
              <div className={styles.column}>
                <section className={styles.productCard}>
                  <div className={styles.productThumb}>
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.imageUrl} alt={item.name} />
                    ) : (
                      <StorefrontArt name={item.name} />
                    )}
                  </div>

                  <div className={styles.productInfo}>
                    <h3 className={styles.productName}>{item.name}</h3>

                    <div className={styles.priceRow}>
                      <strong className={styles.unitPrice}>
                        {formatPrice(item.unitPrice)}
                        {item.unit ? (
                          <span className={styles.unitLabel}>
                            {" "}
                            / {item.unit}
                          </span>
                        ) : null}
                      </strong>
                      {item.originalPrice &&
                      item.originalPrice > item.unitPrice ? (
                        <>
                          <span className={styles.origPrice}>
                            {formatPrice(item.originalPrice)}
                          </span>
                          {item.discountPercent ? (
                            <span className={styles.discountBadge}>
                              -{Math.round(item.discountPercent)}%
                            </span>
                          ) : null}
                        </>
                      ) : null}
                    </div>

                    <div className={styles.qtyRow}>
                      <span className={styles.stockText}>
                        Còn {safeMax} {item.unit || "sản phẩm"}
                      </span>

                      <div className={styles.stepper}>
                        <button
                          type="button"
                          className={styles.stepperBtn}
                          disabled={saving || quantity <= 1}
                          aria-label="Giảm số lượng"
                          onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                        >
                          −
                        </button>
                        <span className={styles.stepperVal}>{quantity}</span>
                        <button
                          type="button"
                          className={styles.stepperBtn}
                          disabled={saving || quantity >= safeMax}
                          aria-label="Tăng số lượng"
                          onClick={() =>
                            setQuantity((q) => Math.min(safeMax, q + 1))
                          }
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                </section>

                <section className={styles.sectionBlock}>
                  <label
                    htmlFor="quick-checkout-note"
                    className={styles.sectionLabel}
                  >
                    Ghi chú cho cửa hàng / shipper (không bắt buộc)
                  </label>
                  <textarea
                    id="quick-checkout-note"
                    rows={2}
                    maxLength={220}
                    value={orderNote}
                    onChange={(e) => setOrderNote(e.target.value)}
                    placeholder="VD: Chọn trái vừa chín, gọi trước khi giao..."
                    className={styles.noteArea}
                    disabled={saving}
                  />
                </section>

                <div className={styles.codBox}>
                  <span className={styles.codIcon} aria-hidden="true">
                    <Banknote size={17} />
                  </span>
                  <div>
                    <p className={styles.codTitle}>
                      Thanh toán khi nhận hàng (COD)
                    </p>
                    <p className={styles.codDesc}>
                      Kiểm tra nông sản tươi mới và thanh toán trực tiếp cho
                      shipper.
                    </p>
                  </div>
                </div>
              </div>

              {/* Cột phải: Địa chỉ giao hàng + Tóm tắt giá */}
              <div className={styles.column}>
                <section className={styles.sectionBlock}>
                  <div className={styles.sectionHeader}>
                    <span className={styles.sectionLabel}>
                      <MapPin size={14} aria-hidden="true" />
                      <span>Địa chỉ giao hàng</span>
                    </span>
                  </div>

                  {hasDeliveryAddress ? (
                    <button
                      type="button"
                      className={styles.addressCard}
                      title="Nhấn để chọn hoặc đổi địa chỉ giao hàng"
                      aria-label="Chọn hoặc đổi địa chỉ giao hàng"
                      disabled={!addressesReady}
                      onClick={() => {
                        setAddressModalMode(
                          savedAddresses.length > 0 ? "list" : "create",
                        );
                        setAddressModalOpen(true);
                      }}
                    >
                      <div className={styles.addressBody}>
                        <div className={styles.addressTop}>
                          <strong>
                            {activeAddress?.label || "Địa chỉ hồ sơ"}
                          </strong>
                          {activeAddress?.is_default ? (
                            <span className={styles.miniPill}>Mặc định</span>
                          ) : null}
                          {shippingQuote?.distanceKm !== null &&
                          shippingQuote?.distanceKm !== undefined ? (
                            <span className={styles.distancePill}>
                              ~{shippingQuote.distanceKm.toFixed(1)} km
                            </span>
                          ) : null}
                        </div>
                        <p className={styles.addressText}>
                          {activeDeliveryAddress}
                        </p>
                      </div>
                      <ChevronRight
                        size={16}
                        className={styles.arrowIcon}
                        aria-hidden="true"
                      />
                    </button>
                  ) : (
                    <div className={styles.warnBox}>
                      <p className={styles.warnTitle}>
                        <AlertTriangle size={14} aria-hidden="true" />
                        <span>{addressesReady ? "Chưa có địa chỉ giao hàng" : addressStatusLabel}</span>
                      </p>
                      <button
                        type="button"
                        className={styles.warnCta}
                        disabled={!addressesReady}
                        onClick={() => {
                          setAddressModalMode("create");
                          setAddressModalOpen(true);
                        }}
                      >
                        <Plus size={14} aria-hidden="true" />
                        <span>Thêm địa chỉ giao hàng</span>
                      </button>
                    </div>
                  )}

                  {hasDeliveryAddress && shippingQuoteError ? (
                    <div className={styles.warnBox} role="alert">
                      <p className={styles.warnTitle}>
                        <AlertTriangle size={14} aria-hidden="true" />
                        <span>{shippingQuoteError}</span>
                      </p>
                      <div className={styles.warnActions}>
                        <button
                          type="button"
                          className={styles.warnSecondaryBtn}
                          onClick={() => setQuoteRetryTick((n) => n + 1)}
                        >
                          <RefreshCw size={13} aria-hidden="true" />
                          <span>Thử lại</span>
                        </button>
                        <button
                          type="button"
                          className={styles.warnCta}
                          onClick={() => {
                            setAddressModalMode(
                              savedAddresses.length > 0 ? "list" : "create",
                            );
                            setAddressModalOpen(true);
                          }}
                        >
                          <span>Đổi địa chỉ</span>
                        </button>
                      </div>
                    </div>
                  ) : null}
                </section>

                <section className={styles.summaryBox}>
                  <div className={styles.summaryRow}>
                    <span>
                      Tiền hàng ({quantity} {item.unit || "sp"})
                    </span>
                    <span className={styles.summaryVal}>
                      {formatPrice(
                        pricing.discountTotal > 0
                          ? pricing.originalTotal
                          : pricing.subtotal,
                      )}
                    </span>
                  </div>

                  {pricing.discountTotal > 0 ? (
                    <div className={styles.summaryRow}>
                      <span className={styles.discountText}>
                        Ưu đãi khuyến mãi
                      </span>
                      <span className={styles.discountText}>
                        -{formatPrice(pricing.discountTotal)}
                      </span>
                    </div>
                  ) : null}

                  <div className={styles.summaryRow}>
                    <span>Phí giao hàng</span>
                    <span className={styles.summaryVal}>
                      {!addressesReady
                        ? addressStatusLabel
                        : !hasDeliveryAddress
                        ? "Chưa có địa chỉ"
                        : shippingQuoteLoading
                          ? "Đang tính..."
                          : shippingQuote
                            ? formatPrice(deliveryFee)
                            : "Chưa khả dụng"}
                    </span>
                  </div>

                  {pricing.discountTotal > 0 ? (
                    <div className={styles.savingsRow}>
                      <Tag size={13} aria-hidden="true" />
                      <span>
                        Tiết kiệm{" "}
                        <strong>{formatPrice(pricing.discountTotal)}</strong>
                      </span>
                    </div>
                  ) : null}

                  <div className={styles.totalRow}>
                    <span>Tổng thanh toán</span>
                    <strong className={styles.totalVal}>
                      {shippingQuote
                        ? formatPrice(pricing.subtotal + deliveryFee)
                        : formatPrice(pricing.subtotal)}
                    </strong>
                  </div>
                </section>
              </div>
            </div>
          </div>

          <footer className={styles.footer}>
            <button
              type="button"
              className={styles.cancelBtn}
              disabled={saving}
              onClick={onClose}
            >
              Đóng
            </button>
            <button
              type="button"
              className={styles.submitBtn}
              disabled={!canSubmit}
              onClick={() => void handleConfirmOrder()}
            >
              <span>{ctaLabel}</span>
            </button>
          </footer>
        </div>
      </div>

      <AddressPickerModal
        open={addressModalOpen}
        addresses={savedAddresses}
        selectedAddressId={activeAddress?.id ?? ""}
        initialMode={addressModalMode}
        onClose={() => setAddressModalOpen(false)}
        onSelect={(addr) => {
          setAddressChoice({ userId: activeUser, id: addr.id });
          setQuoteRetryTick((n) => n + 1);
          setError(null);
        }}
        onSaved={(addr) => {
          showToast({
            tone: "success",
            title: "Đã chọn địa chỉ giao hàng",
            description: `${addr.label}: ${addr.address}`,
          });
        }}
      />
    </>
  );
}
