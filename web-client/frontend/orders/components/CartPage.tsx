"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  ChevronRight,
  ChevronUp,
  MapPin,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  ShoppingBasket,
  Sparkles,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import {
  clearCheckoutIdempotencyKey,
  getCheckoutIdempotencyKey,
} from "@/lib/orders/checkout-idempotency";
import { useAuthStore } from "@/lib/stores/authStore";
import { useCartUiStore } from "@/lib/stores/cartUiStore";
import { useCurrentStore } from "../../stores/useCurrentStore";
import { commerceHref } from "@/lib/stores/commerce-selection";
import AddressPickerModal from "../../addresses/AddressPickerModal";
import { useCustomerAddresses } from "../../addresses/useCustomerAddresses";
import { acquireBodyScrollLock } from "../../shared/body-scroll-lock";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import { StorefrontArt } from "../../shared/components/StorefrontProductCard";
import CommerceStorePicker from "../../stores/CommerceStorePicker";
import CustomerReadFeedback from "../../shared/components/CustomerReadFeedback";
import styles from "./CartPage.module.css";

type CartItemView = {
  cart_item_id: string;
  cart_id: string;
  product_id: string;
  product_name: string;
  product_unit?: string | null;
  product_image_url: string | null;
  quantity: number;
  note: string | null;
  original_price?: number | null;
  discount_percent?: number;
  product_price: number | null;
  subtotal: number;
};

type CartResponse = {
  user_id: string;
  cart_id: string;
  items: CartItemView[];
  original_cart_total?: number;
  discount_total?: number;
  cart_total: number;
};

type SuggestedProduct = {
  productId: string;
  name: string;
  unit: string | null;
  imageUrl: string | null;
  price: number | null;
  isAvailable: boolean;
  availableQuantity: number;
  canPurchase: boolean;
};

type CreateOrderResponse = {
  order_id: string;
  status: "pending";
  total_amount: number;
};

function formatPrice(value: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(Math.round(value))}đ`;
}

export default function CartPage() {
  const sessionId = useAuthStore((state) => state.session?.session_id ?? "");
  const { storeId } = useCurrentStore();
  return <CartPageContent key={`${sessionId}:${storeId}`} />;
}

function CartPageContent() {
  const router = useRouter();
  const initialized = useAuthStore((state) => state.initialized);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const { storeId, storeFetch, loading: selectionLoading } = useCurrentStore();
  const applyCartSnapshot = useCartUiStore((state) => state.applyCartSnapshot);
  const clearCartCount = useCartUiStore((state) => state.clearCartCount);
  const showToast = useCartUiStore((state) => state.showToast);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cartId, setCartId] = useState("");
  const [cartItems, setCartItems] = useState<CartItemView[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const hasInitializedSelection = useRef(false);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savedNoteId, setSavedNoteId] = useState<string | null>(null);
  const [expandedNoteIds, setExpandedNoteIds] = useState<
    Record<string, boolean>
  >({});
  const [orderNote, setOrderNote] = useState("");

  const [suggestions, setSuggestions] = useState<SuggestedProduct[]>([]);
  const [addingSuggestionId, setAddingSuggestionId] = useState<string | null>(
    null,
  );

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
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [quoteRetryTick, setQuoteRetryTick] = useState(0);

  useEffect(() => {
    if (!mobileSheetOpen) return;
    const release = acquireBodyScrollLock();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileSheetOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      release();
    };
  }, [mobileSheetOpen]);

  const activeUser = user?.user_id ?? "";
  const chosenAddressId =
    addressChoice.userId === activeUser ? addressChoice.id : "";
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

  // Load real in-stock suggestions from the active store for "Có thể bạn cần thêm"
  useEffect(() => {
    if (!storeId) return;
    const controller = new AbortController();
    storeFetch("/api/products?limit=12", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => (r.ok ? await r.json() : { items: [] }))
      .then((d: { items?: SuggestedProduct[] }) => {
        if (!controller.signal.aborted) {
          setSuggestions(Array.isArray(d.items) ? d.items : []);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setSuggestions([]);
      });
    return () => controller.abort();
  }, [storeId, storeFetch]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedItems = useMemo(
    () => cartItems.filter((item) => selectedIdSet.has(item.cart_item_id)),
    [cartItems, selectedIdSet],
  );
  const quoteItemIds=useMemo(()=>selectedItems.map(item=>item.cart_item_id),[selectedItems]);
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
    selectedItems.map(item=>[item.cart_item_id,item.quantity,item.product_price]),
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
    Boolean(storeId && isAuthenticated && quoteItemIds.length) &&
    (!addressesReady || (hasDeliveryAddress && shippingState.key !== shippingQuoteKey));
  const deliveryFee = shippingQuote?.fee ?? 0;

  useEffect(() => {
    if (!storeId || !activeDeliveryAddress || !isAuthenticated || !addressesReady || quoteItemIds.length===0) return;
    const controller = new AbortController();
    storeFetch("/api/shipping/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        storeId,
        deliveryAddress: activeDeliveryAddress,
        deliveryAddressId: activeAddress?.id,
        cartItemIds:quoteItemIds,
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
    activeDeliveryAddress,
    activeAddress?.id,
    isAuthenticated,
    addressesReady,
    shippingQuoteKey,
    quoteItemIds,
    storeFetch,
  ]);

  const applyCartState = useCallback(
    (
      cartData: CartResponse,
      bump: boolean,
      autoSelectNewIds = false,
    ) => {
      const items = cartData.items ?? [];
      setCartItems(items);
      setCartId(cartData.cart_id ?? "");
      setNoteDrafts(
        items.reduce<Record<string, string>>((acc, item) => {
          acc[item.cart_item_id] = item.note ?? "";
          return acc;
        }, {}),
      );

      setSelectedIds((prev) => {
        const allIds = items.map((i) => i.cart_item_id);
        if (!hasInitializedSelection.current) {
          hasInitializedSelection.current = true;
          return allIds;
        }
        const validSet = new Set(allIds);
        const retained = prev.filter((id) => validSet.has(id));
        if (autoSelectNewIds) {
          const prevSet = new Set(prev);
          const added = allIds.filter((id) => !prevSet.has(id));
          return [...retained, ...added];
        }
        return retained;
      });

      applyCartSnapshot(cartData, bump);
    },
    [applyCartSnapshot],
  );

  useEffect(() => {
    hasInitializedSelection.current = false;
  }, [storeId, activeUser]);

  useEffect(() => {
    if (!initialized) return;
    if (!isAuthenticated || !user?.user_id) {
      router.replace("/login");
      return;
    }
    if (!storeId) {
      return;
    }

    const controller = new AbortController();
    const loadCart = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await storeFetch(
          `/api/cart?userId=${encodeURIComponent(user.user_id)}`,
          { signal: controller.signal, cache: "no-store" },
        );
        const data = (await response.json()) as
          | CartResponse
          | { error?: string };
        if (!response.ok) {
          const msg =
            typeof data === "object" && data && "error" in data
              ? String(data.error ?? "")
              : "";
          throw new Error(msg || "Không thể tải giỏ hàng.");
        }
        if (!controller.signal.aborted && "items" in data) {
          applyCartState(data, false, false);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setCartItems([]);
          setSelectedIds([]);
          setError(
            err instanceof Error ? err.message : "Không thể tải giỏ hàng.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void loadCart();
    return () => controller.abort();
  }, [
    initialized,
    isAuthenticated,
    user?.user_id,
    storeId,
    storeFetch,
    router,
    applyCartState,
  ]);

  const allSelected =
    cartItems.length > 0 && selectedItems.length === cartItems.length;

  const selectedSummary = useMemo(() => {
    let subtotal = 0;
    let originalTotal = 0;
    let units = 0;
    for (const item of selectedItems) {
      subtotal += item.subtotal;
      const origUnit =
        item.original_price && item.original_price > (item.product_price ?? 0)
          ? item.original_price
          : (item.product_price ?? 0);
      originalTotal += origUnit * item.quantity;
      units += item.quantity;
    }
    subtotal=shippingQuote?.subtotal??subtotal;
    const discountTotal = Math.max(0, originalTotal - subtotal);
    return { subtotal, originalTotal, discountTotal, units };
  }, [selectedItems,shippingQuote]);

  const visibleSuggestions = useMemo(() => {
    const inCartProductIds = new Set(cartItems.map((i) => i.product_id));
    return suggestions
      .filter(
        (p) =>
          p.canPurchase &&
          p.isAvailable &&
          p.availableQuantity > 0 &&
          p.price !== null &&
          !inCartProductIds.has(p.productId),
      )
      .slice(0, 4);
  }, [suggestions, cartItems]);

  const toggleItemSelection = (cartItemId: string) => {
    setSelectedIds((prev) =>
      prev.includes(cartItemId)
        ? prev.filter((id) => id !== cartItemId)
        : [...prev, cartItemId],
    );
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(cartItems.map((item) => item.cart_item_id));
    }
  };

  const mutateCart = async (
    endpoint: string,
    init: RequestInit,
    fallbackMsg: string,
    autoSelectNew = false,
  ) => {
    const response = await storeFetch(endpoint, init);
    const data = (await response.json()) as CartResponse | { error?: string };
    if (!response.ok) {
      const msg =
        typeof data === "object" && data && "error" in data
          ? String(data.error ?? "")
          : "";
      throw new Error(msg || fallbackMsg);
    }
    applyCartState(data as CartResponse, true, autoSelectNew);
  };

  const handleRemoveItem = async (item: CartItemView) => {
    if (!user?.user_id) return;
    setActiveItemId(item.cart_item_id);
    setError(null);
    try {
      await mutateCart(
        "/api/cart",
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: user.user_id,
            productId: item.product_id,
          }),
        },
        "Không thể xóa sản phẩm khỏi giỏ hàng.",
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Không thể xóa sản phẩm khỏi giỏ hàng.";
      setError(msg);
      showToast({ tone: "error", title: "Lỗi cập nhật giỏ", description: msg });
    } finally {
      setActiveItemId(null);
    }
  };

  const handleBulkRemoveSelected = async () => {
    if (!user?.user_id || selectedItems.length === 0 || bulkDeleting) return;
    if (
      selectedItems.length > 1 &&
      !window.confirm(
        `Xóa ${selectedItems.length} sản phẩm đã chọn khỏi giỏ hàng?`,
      )
    ) {
      return;
    }
    setBulkDeleting(true);
    setError(null);
    try {
      for (const item of selectedItems) {
        await mutateCart(
          "/api/cart",
          {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId: user.user_id,
              productId: item.product_id,
            }),
          },
          "Không thể xóa sản phẩm khỏi giỏ hàng.",
        );
      }
      showToast({
        tone: "info",
        title: "Đã dọn giỏ hàng",
        description: `Đã xóa ${selectedItems.length} mặt hàng đã chọn.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Không thể xóa các món đã chọn.";
      setError(msg);
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleChangeQuantity = async (
    item: CartItemView,
    nextQuantity: number,
  ) => {
    if (!user?.user_id) return;
    if (nextQuantity <= 0) {
      await handleRemoveItem(item);
      return;
    }
    setActiveItemId(item.cart_item_id);
    setError(null);
    try {
      await mutateCart(
        "/api/cart",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: user.user_id,
            productId: item.product_id,
            quantity: nextQuantity,
          }),
        },
        "Không thể cập nhật số lượng.",
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Không thể cập nhật số lượng.";
      setError(msg);
      showToast({
        tone: "error",
        title: "Lỗi cập nhật số lượng",
        description: msg,
      });
    } finally {
      setActiveItemId(null);
    }
  };

  const handleAddSuggestion = async (product: SuggestedProduct) => {
    if (!user?.user_id || addingSuggestionId) return;
    setAddingSuggestionId(product.productId);
    setError(null);
    try {
      await mutateCart(
        "/api/cart",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: user.user_id,
            productId: product.productId,
            quantity: 1,
          }),
        },
        "Không thể thêm sản phẩm vào giỏ.",
        true,
      );
      showToast({
        tone: "success",
        title: "Đã thêm vào giỏ",
        description: product.name,
        imageUrl: product.imageUrl,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Không thể thêm vào giỏ hàng.";
      showToast({ tone: "error", title: "Chưa thêm được", description: msg });
    } finally {
      setAddingSuggestionId(null);
    }
  };

  const handleSaveItemNote = async (item: CartItemView) => {
    if (!user?.user_id) return;
    const trimmed = (noteDrafts[item.cart_item_id] ?? "").trim();
    if (trimmed === (item.note ?? "").trim()) return;
    try {
      await mutateCart(
        "/api/cart/note",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: user.user_id,
            cartItemId: item.cart_item_id,
            note: trimmed,
          }),
        },
        "Không thể lưu ghi chú.",
      );
      setSavedNoteId(item.cart_item_id);
      window.setTimeout(() => {
        setSavedNoteId((prev) => (prev === item.cart_item_id ? null : prev));
      }, 1800);
    } catch (err) {
      showToast({
        tone: "error",
        title: "Không lưu được ghi chú",
        description:
          err instanceof Error ? err.message : "Vui lòng thử lại sau.",
      });
    }
  };

  const checkoutInFlight = useRef(false);

  const handleCheckout = async () => {
    if (checkoutInFlight.current) return;
    if (!user?.user_id || !cartId || cartItems.length === 0) {
      setError("Giỏ hàng trống hoặc thông tin chưa đầy đủ.");
      return;
    }
    if (selectedItems.length === 0) {
      setError("Vui lòng tích chọn ít nhất 1 sản phẩm muốn đặt mua.");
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
          "Đang tính phí giao hàng. Bạn vui lòng chờ giây lát hoặc đổi địa chỉ khác.",
      );
      return;
    }
    if (!storeId) {
      setError("Vui lòng chọn cửa hàng trước khi đặt hàng.");
      return;
    }

    const checkoutContext = {
      userId: user.user_id,
      storeId,
      cartId,
      items: selectedItems.map((item) => ({
        cart_item_id: item.cart_item_id,
        quantity: item.quantity,
        note: (noteDrafts[item.cart_item_id] ?? item.note ?? "").trim(),
      })),
      deliveryAddress: activeDeliveryAddress,
      deliveryAddressId: activeAddress?.id,
      deliveryFee,
      note:orderNote.trim(),
      paymentMethod: "cod",
    };

    const idempotencyKey = getCheckoutIdempotencyKey(checkoutContext);
    checkoutInFlight.current = true;
    setSaving(true);
    setError(null);

    let orderConfirmed = false;
    try {
      await Promise.all(
        selectedItems.map(async (item) => {
          const trimmed = (noteDrafts[item.cart_item_id] ?? "").trim();
          if (trimmed === (item.note ?? "").trim()) return;
          const saved=await storeFetch("/api/cart/note", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId: user.user_id,
              cartItemId: item.cart_item_id,
              note: trimmed,
            }),
          });
          if(!saved.ok)throw new Error("Không lưu được ghi chú sản phẩm.");
        }),
      );

      const response = await storeFetch("/api/orders/checkout-selected", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          userId: user.user_id,
          storeId,
          cartItemIds: selectedItems.map((i) => i.cart_item_id),
          deliveryAddress: activeDeliveryAddress,
          deliveryAddressId: activeAddress?.id,
          idempotencyKey,
          expectedTotal:shippingQuote.total,
          note: orderNote.trim() || undefined,
          paymentMethod: "cod",
        }),
      });

      const data = (await response.json()) as
        | CreateOrderResponse
        | { error?: string };
      if (!response.ok) {
        if(response.status===409)setQuoteRetryTick(tick=>tick+1);
        const msg =
          typeof data === "object" && data && "error" in data
            ? String(data.error ?? "")
            : "";
        throw new Error(msg || "Không thể tạo đơn hàng.");
      }

      const created = data as CreateOrderResponse;
      clearCheckoutIdempotencyKey(checkoutContext);

      const remainingItems = cartItems.filter(
        (item) => !selectedIdSet.has(item.cart_item_id),
      );
      if (remainingItems.length === 0) {
        clearCartCount();
      } else {
        applyCartSnapshot({ items: remainingItems }, false);
      }

      orderConfirmed = true;
      setAddressChoice({ userId: "", id: "" });
      showToast({
        tone: "success",
        title: "Đặt hàng thành công!",
        description:
          remainingItems.length > 0
            ? `Đơn #${created.order_id.slice(0, 8).toUpperCase()} đã được tạo. ${remainingItems.length} món chưa chọn vẫn được giữ trong giỏ.`
            : `Đơn #${created.order_id.slice(0, 8).toUpperCase()} đang chờ cửa hàng xác nhận.`,
      });
      router.push(commerceHref(`/orders/${created.order_id}`, storeId, "orders"));
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Không thể tạo đơn hàng.";
      setError(msg);
      showToast({
        tone: "error",
        title: "Đặt hàng chưa thành công",
        description: msg,
      });
    } finally {
      checkoutInFlight.current = orderConfirmed;
      setSaving(false);
    }
  };

  const canCheckout = Boolean(
    !saving &&
      selectedItems.length > 0 &&
      hasDeliveryAddress &&
      shippingQuote &&
      storeId,
  );

  const checkoutButtonLabel = saving
    ? "Đang tạo đơn hàng..."
    : selectedItems.length === 0
      ? "Chọn sản phẩm muốn đặt"
      : !addressesReady
        ? addressStatusLabel
        : !hasDeliveryAddress
          ? "Thêm địa chỉ giao hàng"
          : shippingQuoteLoading
            ? "Đang tính phí giao hàng..."
            : !shippingQuote
              ? "Chưa tính được phí giao hàng"
              : `Đặt ${selectedItems.length} món · ${formatPrice(selectedSummary.subtotal + deliveryFee)}`;

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <StorefrontPageHeader
          title="Giỏ hàng"
          description="Chọn đúng những sản phẩm bạn muốn mua đợt này, chọn địa chỉ giao và đặt đơn ngay."
          backHref="/dashboard"
          backLabel="Quay lại Trang chủ"
          action={
            <Link href={`/orders?returnTo=${encodeURIComponent(commerceHref("/cart", storeId, "cart"))}`} className={styles.headerOrdersLink}>
              <Package size={15} aria-hidden="true" />
              <span>Đơn hàng của tôi</span>
              <ChevronRight size={14} aria-hidden="true" />
            </Link>
          }
        />

        <CommerceStorePicker />

        <main className={styles.main}>
          {addressLoadError ? <CustomerReadFeedback error message={savedAddresses.length ? "Chưa cập nhật được sổ địa chỉ. Các địa chỉ đã tải vẫn được giữ lại." : "Không tải được sổ địa chỉ."} pending={addressesFetching} onRetry={() => void refetchAddresses()} /> : null}
          {error ? (
            <p className={styles.errorBanner} role="alert">
              {error}
            </p>
          ) : null}

          {!initialized || selectionLoading || (isAuthenticated && storeId && loading) ? (
            <div className={styles.statusCard} role="status">
              <p className={styles.statusSub}>Đang tải giỏ hàng của bạn...</p>
            </div>
          ) : !storeId ? (
            <div className={styles.statusCard}>
              <span className={styles.statusIcon} aria-hidden="true">
                <MapPin size={24} />
              </span>
              <p className={styles.statusTitle}>Chưa có giỏ hàng để hiển thị</p>
              <p className={styles.statusSub}>
                Khi bạn thêm sản phẩm, giỏ hàng của cửa hàng đó sẽ xuất hiện tại đây.
              </p>
              <Link href="/dashboard" className={styles.statusCta}>Tiếp tục mua sắm</Link>
            </div>
          ) : cartItems.length === 0 ? (
            <div className={styles.statusCard}>
              <span className={styles.statusIcon} aria-hidden="true">
                <ShoppingBasket size={24} />
              </span>
              <p className={styles.statusTitle}>Giỏ hàng của bạn đang trống</p>
              <p className={styles.statusSub}>
                Khám phá rau củ, trái cây tươi sạch mỗi ngày và thêm vào giỏ để
                đặt giao tận nhà nhé.
              </p>
              <Link href="/dashboard" className={styles.statusCta}>
                <span>Tiếp tục mua sắm</span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <div className={styles.cartLayout}>
              <section
                className={styles.cartListColumn}
                aria-label="Danh sách sản phẩm trong giỏ"
              >
                <div className={styles.cartCountBar}>
                  <label className={styles.selectAllLabel}>
                    <input
                      type="checkbox"
                      className={styles.checkbox}
                      checked={allSelected}
                      onChange={toggleSelectAll}
                    />
                    <span className={styles.cartCountTitle}>Chọn tất cả</span>
                    <span className={styles.cartCountBadge}>
                      {selectedItems.length}/{cartItems.length}
                    </span>
                  </label>

                  <div className={styles.countBarActions}>
                    {selectedItems.length > 0 ? (
                      <>
                        <button
                          type="button"
                          className={styles.bulkDeleteBtn}
                          disabled={bulkDeleting || saving}
                          onClick={() => void handleBulkRemoveSelected()}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          <span>
                            {bulkDeleting
                              ? "Đang xóa…"
                              : `Xóa đã chọn (${selectedItems.length})`}
                          </span>
                        </button>
                        <span
                          className={styles.countBarDivider}
                          aria-hidden="true"
                        />
                      </>
                    ) : null}
                    <Link href="/dashboard" className={styles.continueLink}>
                      <Plus size={14} aria-hidden="true" />
                      <span>Chọn thêm</span>
                    </Link>
                  </div>
                </div>

                {cartItems.map((item) => {
                  const busy = activeItemId === item.cart_item_id;
                  const checked = selectedIdSet.has(item.cart_item_id);
                  const unit = item.product_unit?.trim() || null;
                  const hasDiscount = Boolean(
                    item.discount_percent &&
                      item.discount_percent > 0 &&
                      item.original_price,
                  );

                  return (
                    <article
                      key={item.cart_item_id}
                      className={`${styles.itemCard} ${
                        checked ? styles.itemCardSelected : styles.itemCardMuted
                      }`}
                    >
                      <div className={styles.itemMain}>
                        <label
                          className={styles.itemCheckWrap}
                          aria-label={`Chọn mua ${item.product_name}`}
                        >
                          <input
                            type="checkbox"
                            className={styles.checkbox}
                            checked={checked}
                            onChange={() =>
                              toggleItemSelection(item.cart_item_id)
                            }
                          />
                        </label>

                        <Link
                          href={commerceHref(`/product-detail/${item.product_id}` + "?backTo=%2Fcart", storeId, "cart")}
                          className={styles.itemThumb}
                          aria-label={`Xem chi tiết ${item.product_name}`}
                        >
                          {item.product_image_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.product_image_url}
                              alt={item.product_name}
                            />
                          ) : (
                            <StorefrontArt name={item.product_name} />
                          )}
                        </Link>

                        <div className={styles.itemInfo}>
                          <div className={styles.itemTopRow}>
                            <Link
                              href={commerceHref(`/product-detail/${item.product_id}` + "?backTo=%2Fcart", storeId, "cart")}
                              className={styles.itemName}
                            >
                              {item.product_name}
                            </Link>
                            <button
                              type="button"
                              className={styles.removeIconBtn}
                              onClick={() => void handleRemoveItem(item)}
                              disabled={busy}
                              title={`Xóa ${item.product_name} khỏi giỏ`}
                              aria-label={`Xóa ${item.product_name}`}
                            >
                              <Trash2 size={16} aria-hidden="true" />
                            </button>
                          </div>

                          <p className={styles.itemUnitMeta}>
                            Đơn giá:{" "}
                            {item.product_price !== null
                              ? `${formatPrice(item.product_price)}${unit ? ` / ${unit}` : ""}`
                              : "Đang cập nhật"}
                          </p>

                          <div className={styles.itemPriceControlsRow}>
                                <div className={styles.itemPriceGroup}>
                                  <p className={styles.itemSubtotal}>
                                    {formatPrice(item.subtotal)}
                                  </p>
                                  {hasDiscount && item.original_price ? (
                                    <span className={styles.itemDiscountMeta}>
                                      <span className={styles.itemOriginalPrice}>
                                        {formatPrice(
                                          item.original_price * item.quantity,
                                        )}
                                      </span>
                                      <span className={styles.itemDiscountBadge}>
                                        -{Math.round(item.discount_percent ?? 0)}%
                                      </span>
                                    </span>
                                  ) : null}
                                </div>

                            <div className={styles.stepper}>
                              <button
                                type="button"
                                className={styles.stepperBtn}
                                onClick={() =>
                                  void handleChangeQuantity(
                                    item,
                                    item.quantity - 1,
                                  )
                                }
                                disabled={busy}
                                aria-label={`Giảm số lượng ${item.product_name}`}
                              >
                                −
                              </button>
                              <span className={styles.stepperVal}>
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                className={styles.stepperBtn}
                                onClick={() =>
                                  void handleChangeQuantity(
                                    item,
                                    item.quantity + 1,
                                  )
                                }
                                disabled={busy}
                                aria-label={`Tăng số lượng ${item.product_name}`}
                              >
                                +
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>

                      {(() => {
                        const draftVal = noteDrafts[item.cart_item_id] ?? "";
                        const noteOpenOnMobile = Boolean(
                          expandedNoteIds[item.cart_item_id] ||
                            draftVal.trim().length > 0,
                        );
                        return (
                          <div
                            className={`${styles.itemNoteRow}${!noteOpenOnMobile ? ` ${styles.itemNoteCollapsedMobile}` : ""}`}
                          >
                            {!noteOpenOnMobile ? (
                              <button
                                type="button"
                                className={styles.itemNoteToggleMobile}
                                onClick={() =>
                                  setExpandedNoteIds((prev) => ({
                                    ...prev,
                                    [item.cart_item_id]: true,
                                  }))
                                }
                              >
                                <Pencil size={12} aria-hidden="true" />
                                <span>Thêm ghi chú cho món này</span>
                              </button>
                            ) : null}
                            <input
                              type="text"
                              className={styles.itemNoteInput}
                              value={draftVal}
                              onChange={(e) =>
                                setNoteDrafts((prev) => ({
                                  ...prev,
                                  [item.cart_item_id]: e.target.value,
                                }))
                              }
                              onBlur={() => void handleSaveItemNote(item)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void handleSaveItemNote(item);
                                }
                              }}
                              placeholder="Ghi chú riêng (vd: chọn trái vừa chín)..."
                              aria-label={`Ghi chú cho ${item.product_name}`}
                            />
                            {savedNoteId === item.cart_item_id ? (
                              <span className={styles.noteStatus}>Đã lưu</span>
                            ) : null}
                          </div>
                        );
                      })()}
                    </article>
                  );
                })}
              </section>

              <aside
                id="cart-checkout-section"
                className={styles.checkoutCard}
                aria-label="Thông tin đặt hàng"
              >
                <h2 className={styles.checkoutHeading}>Thông tin đặt hàng</h2>

                {/* Địa chỉ giao hàng — Trên mobile đã có thanh Giao đến ở đầu trang nên ẩn khối lặp này */}
                <div
                  className={`${styles.fieldBlock} ${styles.desktopAddressBlock}`}
                >
                  <div className={styles.fieldHeader}>
                    <span className={styles.fieldLabel}>
                      <MapPin size={14} aria-hidden="true" />
                      <span>Địa chỉ giao hàng</span>
                    </span>
                  </div>

                  {hasDeliveryAddress ? (
                    <button
                      type="button"
                      className={styles.addressPreviewCard}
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
                      <div className={styles.addressPreviewBody}>
                        <div className={styles.addressPreviewTop}>
                          <strong className={styles.addressPreviewLabel}>
                            {activeAddress?.label || "Địa chỉ hồ sơ"}
                          </strong>
                          {activeAddress?.is_default ? (
                            <span className={styles.defaultMiniPill}>
                              Mặc định
                            </span>
                          ) : null}
                          {shippingQuote?.distanceKm !== null &&
                          shippingQuote?.distanceKm !== undefined ? (
                            <span className={styles.distanceMiniPill}>
                              ~{shippingQuote.distanceKm.toFixed(1)} km
                            </span>
                          ) : null}
                        </div>
                        <p className={styles.addressPreviewText}>
                          {activeDeliveryAddress}
                        </p>
                      </div>
                      <ChevronRight
                        size={16}
                        className={styles.addressPreviewArrow}
                        aria-hidden="true"
                      />
                    </button>
                  ) : (
                    <div className={styles.addressWarningCard} role="status">
                      <p className={styles.addressWarningTitle}>
                        <AlertTriangle size={15} aria-hidden="true" />
                        <span>{addressesReady ? "Bạn chưa có địa chỉ giao hàng" : addressStatusLabel}</span>
                      </p>
                      <p className={styles.addressWarningDesc}>
                        Thêm địa chỉ giao ngay tại đây — tự động lưu vào Sổ địa
                        chỉ và tính phí ship chính xác.
                      </p>
                      <div className={styles.addressWarningActions}>
                        <button
                          type="button"
                          className={styles.inlineActionLink}
                          onClick={() => {
                            setAddressModalMode("create");
                            setAddressModalOpen(true);
                          }}
                        >
                          <Plus size={14} aria-hidden="true" />
                          <span>Thêm địa chỉ giao hàng</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {hasDeliveryAddress && shippingQuoteError ? (
                  <div className={styles.addressWarningCard} role="alert">
                    <p className={styles.addressWarningTitle}>
                      <AlertTriangle size={15} aria-hidden="true" />
                      <span>Chưa tính được phí giao hàng</span>
                    </p>
                    <p className={styles.addressWarningDesc}>
                      {shippingQuoteError}
                    </p>
                    <div className={styles.addressWarningActions}>
                      <button
                        type="button"
                        className={styles.inlineActionBtn}
                        onClick={() => setQuoteRetryTick((n) => n + 1)}
                      >
                        <RefreshCw size={13} aria-hidden="true" />
                        <span>Thử tính lại</span>
                      </button>
                      <button
                        type="button"
                        className={styles.inlineActionLink}
                        onClick={() => {
                          setAddressModalMode(
                            savedAddresses.length > 0 ? "list" : "create",
                          );
                          setAddressModalOpen(true);
                        }}
                      >
                        <span>Đổi địa chỉ khác</span>
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className={styles.fieldBlock}>
                  <label htmlFor="cart-order-note" className={styles.fieldLabel}>
                    Ghi chú cho đơn hàng (không bắt buộc)
                  </label>
                  <textarea
                    id="cart-order-note"
                    className={styles.orderNoteArea}
                    rows={2}
                    value={orderNote}
                    onChange={(e) => setOrderNote(e.target.value)}
                    placeholder="Ví dụ: Giao giờ hành chính, gọi trước khi đến..."
                    disabled={saving}
                  />
                </div>

                <div className={styles.paymentMethodCard}>
                  <span className={styles.paymentIconBox} aria-hidden="true">
                    <Banknote size={18} />
                  </span>
                  <div>
                    <p className={styles.paymentTitle}>
                      Thanh toán khi nhận hàng (COD)
                    </p>
                    <p className={styles.paymentDesc}>
                      Kiểm tra nông sản tươi mới và thanh toán trực tiếp cho
                      nhân viên giao hàng.
                    </p>
                  </div>
                </div>

                <div className={styles.summaryBlock}>
                  <div className={styles.summaryRow}>
                    <span>
                      Đã chọn ({selectedItems.length} mặt hàng ·{" "}
                      {selectedSummary.units} sp)
                    </span>
                    <span className={styles.summaryValue}>
                      {formatPrice(
                        selectedSummary.discountTotal > 0
                          ? selectedSummary.originalTotal
                          : selectedSummary.subtotal,
                      )}
                    </span>
                  </div>

                  {selectedSummary.discountTotal > 0 ? (
                    <div className={styles.summaryRow}>
                      <span className={styles.summaryDiscount}>
                        Ưu đãi khuyến mãi
                      </span>
                      <span className={styles.summaryDiscount}>
                        -{formatPrice(selectedSummary.discountTotal)}
                      </span>
                    </div>
                  ) : null}

                  <div className={styles.summaryRow}>
                    <span>Phí giao hàng</span>
                    <span className={styles.summaryValue}>
                      {selectedItems.length === 0
                        ? "0đ"
                        : !addressesReady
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

                  {selectedSummary.discountTotal > 0 ? (
                    <div className={styles.savingsBanner}>
                      <Tag size={14} aria-hidden="true" />
                      <span>
                        Tiết kiệm{" "}
                        <strong>
                          {formatPrice(selectedSummary.discountTotal)}
                        </strong>{" "}
                        cho đơn hàng này
                      </span>
                    </div>
                  ) : null}

                  <div className={styles.summaryTotalRow}>
                    <span>Tổng thanh toán</span>
                    <span className={styles.summaryTotalVal}>
                      {selectedItems.length === 0
                        ? "0đ"
                        : shippingQuote
                          ? formatPrice(selectedSummary.subtotal + deliveryFee)
                          : formatPrice(selectedSummary.subtotal)}
                    </span>
                  </div>

                  {selectedItems.length > 0 &&
                  selectedItems.length < cartItems.length ? (
                    <p className={styles.partialNote}>
                      {cartItems.length - selectedItems.length} sản phẩm chưa
                      chọn sẽ vẫn được giữ nguyên trong giỏ hàng của bạn.
                    </p>
                  ) : null}
                </div>

                <button
                  type="button"
                  className={styles.checkoutBtn}
                  onClick={() => void handleCheckout()}
                  disabled={!canCheckout}
                >
                  <span>{checkoutButtonLabel}</span>
                </button>
              </aside>
            </div>
          )}

          {/* Có thể bạn cần thêm — tận dụng diện tích hợp lý bằng sản phẩm thật cùng cửa hàng */}
          {storeId && visibleSuggestions.length > 0 ? (
            <section
              className={styles.suggestionsSection}
              aria-label="Có thể bạn cần thêm"
            >
              <div className={styles.suggestionsHeader}>
                <div className={styles.suggestionsTitleGroup}>
                  <span className={styles.suggestionsIcon} aria-hidden="true">
                    <Sparkles size={16} />
                  </span>
                  <div>
                    <h2 className={styles.suggestionsTitle}>
                      Có thể bạn cần thêm
                    </h2>
                    <p className={styles.suggestionsSub}>
                      Gộp chung 1 chuyến giao để tối ưu phí vận chuyển.
                    </p>
                  </div>
                </div>
                <Link href="/dashboard" className={styles.continueLink}>
                  <span>Xem tất cả</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </Link>
              </div>

              <div className={styles.suggestionsGrid}>
                {visibleSuggestions.map((product) => {
                  const adding = addingSuggestionId === product.productId;
                  return (
                    <article
                      key={product.productId}
                      className={styles.suggestionCard}
                    >
                      <Link
                        href={commerceHref(`/product-detail/${product.productId}` + "?backTo=%2Fcart", storeId, "cart")}
                        className={styles.suggestionThumb}
                      >
                        {product.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={product.imageUrl} alt={product.name} />
                        ) : (
                          <StorefrontArt name={product.name} />
                        )}
                      </Link>
                      <div className={styles.suggestionBody}>
                        <Link
                          href={commerceHref(`/product-detail/${product.productId}` + "?backTo=%2Fcart", storeId, "cart")}
                          className={styles.suggestionName}
                        >
                          {product.name}
                        </Link>
                        <p className={styles.suggestionPrice}>
                          {product.price !== null ? (
                            <>
                              <span>{formatPrice(product.price)}</span>
                              {product.unit ? (
                                <span className={styles.suggestionUnit}>
                                  /{product.unit}
                                </span>
                              ) : null}
                            </>
                          ) : (
                            "Đang cập nhật"
                          )}
                        </p>
                        <button
                          type="button"
                          className={styles.suggestionAddBtn}
                          disabled={adding}
                          onClick={() => void handleAddSuggestion(product)}
                        >
                          <Plus size={14} aria-hidden="true" />
                          <span>{adding ? "Đang thêm..." : "Thêm vào giỏ"}</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}
        </main>
      </div>

      {/* Bottom Sheet Chi tiết thanh toán kiểu TikTok Shop (chỉ Mobile <= 1023px) */}
      {mobileSheetOpen &&
      !loading &&
      isAuthenticated &&
      storeId &&
      cartItems.length > 0 ? (
        <>
          <div
            className={styles.mobileSheetBackdrop}
            aria-hidden="true"
            onClick={() => setMobileSheetOpen(false)}
          />
          <section
            className={styles.mobileSheet}
            role="dialog"
            aria-modal="true"
            aria-label="Chi tiết thanh toán"
          >
            <div className={styles.mobileSheetHandleWrap} aria-hidden="true">
              <span className={styles.mobileSheetHandle} />
            </div>
            <div className={styles.mobileSheetHeader}>
              <h2 className={styles.mobileSheetTitle}>Chi tiết thanh toán</h2>
              <button
                type="button"
                className={styles.mobileSheetClose}
                aria-label="Đóng chi tiết thanh toán"
                onClick={() => setMobileSheetOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className={styles.mobileSheetBody}>
              {/* Địa chỉ giao hàng */}
              <div className={styles.fieldBlock}>
                <span className={styles.fieldLabel}>
                  <MapPin size={14} aria-hidden="true" />
                  <span>Địa chỉ giao hàng</span>
                </span>
                {hasDeliveryAddress ? (
                  <button
                    type="button"
                    className={styles.addressPreviewCard}
                    disabled={!addressesReady}
                    onClick={() => {
                      setAddressModalMode(
                        savedAddresses.length > 0 ? "list" : "create",
                      );
                      setAddressModalOpen(true);
                    }}
                  >
                    <div className={styles.addressPreviewBody}>
                      <div className={styles.addressPreviewTop}>
                        <strong className={styles.addressPreviewLabel}>
                          {activeAddress?.label || "Địa chỉ hồ sơ"}
                        </strong>
                        {activeAddress?.is_default ? (
                          <span className={styles.defaultMiniPill}>
                            Mặc định
                          </span>
                        ) : null}
                        {shippingQuote?.distanceKm !== null &&
                        shippingQuote?.distanceKm !== undefined ? (
                          <span className={styles.distanceMiniPill}>
                            ~{shippingQuote.distanceKm.toFixed(1)} km
                          </span>
                        ) : null}
                      </div>
                      <p className={styles.addressPreviewText}>
                        {activeDeliveryAddress}
                      </p>
                    </div>
                    <ChevronRight
                      size={16}
                      className={styles.addressPreviewArrow}
                      aria-hidden="true"
                    />
                  </button>
                ) : (
                  <div className={styles.addressWarningCard} role="status">
                    <p className={styles.addressWarningTitle}>
                      <AlertTriangle size={15} aria-hidden="true" />
                      <span>Bạn chưa có địa chỉ giao hàng</span>
                    </p>
                    <div className={styles.addressWarningActions}>
                      <button
                        type="button"
                        className={styles.inlineActionLink}
                        onClick={() => {
                          setAddressModalMode("create");
                          setAddressModalOpen(true);
                        }}
                      >
                        <Plus size={14} aria-hidden="true" />
                        <span>Thêm địa chỉ giao hàng</span>
                      </button>
                    </div>
                  </div>
                )}

                {hasDeliveryAddress && shippingQuoteError ? (
                  <div className={styles.addressWarningCard} role="alert">
                    <p className={styles.addressWarningTitle}>
                      <AlertTriangle size={15} aria-hidden="true" />
                      <span>Chưa tính được phí giao hàng</span>
                    </p>
                    <p className={styles.addressWarningDesc}>
                      {shippingQuoteError}
                    </p>
                    <div className={styles.addressWarningActions}>
                      <button
                        type="button"
                        className={styles.inlineActionBtn}
                        onClick={() => setQuoteRetryTick((n) => n + 1)}
                      >
                        <RefreshCw size={13} aria-hidden="true" />
                        <span>Thử tính lại</span>
                      </button>
                      <button
                        type="button"
                        className={styles.inlineActionLink}
                        onClick={() => {
                          setAddressModalMode(
                            savedAddresses.length > 0 ? "list" : "create",
                          );
                          setAddressModalOpen(true);
                        }}
                      >
                        <span>Đổi địa chỉ khác</span>
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Ghi chú đơn hàng */}
              <div className={styles.fieldBlock}>
                <label
                  htmlFor="mobile-cart-order-note"
                  className={styles.fieldLabel}
                >
                  Ghi chú cho đơn hàng (không bắt buộc)
                </label>
                <textarea
                  id="mobile-cart-order-note"
                  className={styles.orderNoteArea}
                  rows={2}
                  value={orderNote}
                  onChange={(e) => setOrderNote(e.target.value)}
                  placeholder="Ví dụ: Giao giờ hành chính, gọi trước khi đến..."
                  disabled={saving}
                />
              </div>

              {/* Phương thức thanh toán */}
              <div className={styles.paymentMethodCard}>
                <span className={styles.paymentIconBox} aria-hidden="true">
                  <Banknote size={18} />
                </span>
                <div>
                  <p className={styles.paymentTitle}>
                    Thanh toán khi nhận hàng (COD)
                  </p>
                </div>
              </div>

              {/* Chi tiết tiền hàng & phí giao hàng */}
              <div className={styles.summaryBlock}>
                <div className={styles.summaryRow}>
                  <span>
                    Đã chọn ({selectedItems.length} mặt hàng ·{" "}
                    {selectedSummary.units} sp)
                  </span>
                  <span className={styles.summaryValue}>
                    {formatPrice(
                      selectedSummary.discountTotal > 0
                        ? selectedSummary.originalTotal
                        : selectedSummary.subtotal,
                    )}
                  </span>
                </div>

                {selectedSummary.discountTotal > 0 ? (
                  <div className={styles.summaryRow}>
                    <span className={styles.summaryDiscount}>
                      Ưu đãi khuyến mãi
                    </span>
                    <span className={styles.summaryDiscount}>
                      -{formatPrice(selectedSummary.discountTotal)}
                    </span>
                  </div>
                ) : null}

                <div className={styles.summaryRow}>
                  <span>Phí giao hàng</span>
                  <span className={styles.summaryValue}>
                    {selectedItems.length === 0
                      ? "0đ"
                      : !addressesReady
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

                {selectedSummary.discountTotal > 0 ? (
                  <div className={styles.savingsBanner}>
                    <Tag size={14} aria-hidden="true" />
                    <span>
                      Tiết kiệm{" "}
                      <strong>
                        {formatPrice(selectedSummary.discountTotal)}
                      </strong>{" "}
                      cho đơn hàng này
                    </span>
                  </div>
                ) : null}

                <div className={styles.summaryTotalRow}>
                  <span>Tổng thanh toán</span>
                  <span className={styles.summaryTotalVal}>
                    {selectedItems.length === 0
                      ? "0đ"
                      : shippingQuote
                        ? formatPrice(selectedSummary.subtotal + deliveryFee)
                        : formatPrice(selectedSummary.subtotal)}
                  </span>
                </div>

                {selectedItems.length > 0 &&
                selectedItems.length < cartItems.length ? (
                  <p className={styles.partialNote}>
                    {cartItems.length - selectedItems.length} sản phẩm chưa chọn
                    sẽ vẫn được giữ nguyên trong giỏ hàng của bạn.
                  </p>
                ) : null}
              </div>
            </div>
          </section>
        </>
      ) : null}

      {/* Thanh đặt hàng dính đáy trên Mobile (TikTok Shop / Shopee style — ẩn trên Desktop >= 1024px) */}
      {!loading && isAuthenticated && storeId && cartItems.length > 0 ? (
        <div
          className={styles.mobileStickyBar}
          role="region"
          aria-label="Tổng thanh toán và đặt hàng nhanh"
        >
          <label className={styles.mobileStickyCheck}>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={allSelected}
              onChange={toggleSelectAll}
            />
            <span>Tất cả</span>
          </label>

          <button
            type="button"
            className={styles.mobileStickyTotalBtn}
            aria-expanded={mobileSheetOpen}
            aria-label={
              mobileSheetOpen
                ? "Thu gọn chi tiết thanh toán"
                : "Xem chi tiết thanh toán"
            }
            onClick={() => setMobileSheetOpen((prev) => !prev)}
          >
            <span className={styles.mobileStickyLabelRow}>
              <span className={styles.mobileStickyLabel}>Tổng cộng</span>
              <ChevronUp
                size={14}
                className={`${styles.mobileStickyChevron}${mobileSheetOpen ? ` ${styles.mobileStickyChevronOpen}` : ""}`}
                aria-hidden="true"
              />
            </span>
            <strong className={styles.mobileStickyPrice}>
              {selectedItems.length === 0
                ? "0đ"
                : shippingQuote
                  ? formatPrice(selectedSummary.subtotal + deliveryFee)
                  : formatPrice(selectedSummary.subtotal)}
            </strong>
            {hasDeliveryAddress && shippingQuoteError ? (
              <span className={styles.mobileStickyWarn}>
                Lỗi phí ship · Xem chi tiết
              </span>
            ) : selectedSummary.discountTotal > 0 ? (
              <span className={styles.mobileStickySave}>
                Tiết kiệm {formatPrice(selectedSummary.discountTotal)}
              </span>
            ) : (
              <span className={styles.mobileStickyHint}>
                {mobileSheetOpen ? "Thu gọn" : "Xem chi tiết"}
              </span>
            )}
          </button>

          <button
            type="button"
            className={styles.mobileStickyCta}
            disabled={
              saving ||
              !addressesReady ||
              selectedItems.length === 0 ||
              (hasDeliveryAddress && shippingQuoteLoading)
            }
            onClick={() => {
              if (!hasDeliveryAddress) {
                setAddressModalMode("create");
                setAddressModalOpen(true);
                return;
              }
              if (!shippingQuote) {
                setMobileSheetOpen(true);
                return;
              }
              setMobileSheetOpen(false);
              void handleCheckout();
            }}
          >
            {saving
              ? "Đang đặt..."
              : selectedItems.length === 0
                ? "Chọn món"
                : !addressesReady
                  ? addressStatusLabel
                  : !hasDeliveryAddress
                    ? "Thêm địa chỉ"
                    : shippingQuoteLoading
                      ? "Đang tính..."
                      : !shippingQuote
                        ? "Xem phí ship"
                        : `Đặt hàng (${selectedItems.length})`}
          </button>
        </div>
      ) : null}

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
    </div>
  );
}
