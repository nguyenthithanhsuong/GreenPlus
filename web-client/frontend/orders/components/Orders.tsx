"use client";

import { storeFetch } from "@/lib/stores/store-fetch";
import {
  getCheckoutIdempotencyKey,
  clearCheckoutIdempotencyKey,
} from "@/lib/orders/checkout-idempotency";
import { useSelectedStoreId } from "@/lib/stores/use-selected-store";
import CommerceStorePicker from "../../stores/CommerceStorePicker";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import NavigationBar from "../../dashboard/components/NavigationBar";
import ConfirmationDialog from "../../shared/components/ConfirmationDialog";
import { useAuthStore } from "@/lib/stores/authStore";
import {
  SCREEN_BACKGROUND_GRADIENT,
  SCREEN_CONTENT_PADDING_X,
  SCREEN_HEADER_PADDING_X,
  SCREEN_MAX_WIDTH_PX,
  SCREEN_SIDE_PADDING_PX,
} from "../../shared/screen.styles";

type OrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "delivering"
  | "completed"
  | "cancelled";
type MainTab = "cart" | "orders";

type CartItemView = {
  cart_item_id: string;
  cart_id: string;
  product_id: string;
  product_name: string;
  product_image_url: string | null;
  quantity: number;
  note: string | null;
  product_price: number | null;
  subtotal: number;
};

type CartResponse = {
  user_id: string;
  cart_id: string;
  items: CartItemView[];
  cart_total: number;
};

type OrderItem = {
  order_id: string;
  order_date: string;
  status: OrderStatus;
  status_label: string;
  total_amount: number;
  delivery_address: string;
  delivery_fee: number;
  note: string | null;
  created_at: string;
  preview_images: string[];
};

type OrdersResponse = {
  items: OrderItem[];
};

type CreateOrderResponse = {
  order_id: string;
  status: "pending";
  total_amount: number;
};

type SubscriptionSummaryItem = {
  subscriptionId: string;
  userId: string;
  productId: string;
  schedule: string;
  status: string;
  startDate: string;
  nextDeliveryPreview: string;
};

type SubscriptionListResponse = {
  subscriptions: SubscriptionSummaryItem[];
};

type StatusConfig = {
  label: string;
  cardBorder: string;
  chipBg: string;
  chipBorder: string;
  chipText: string;
};

type OrderCardActionKind =
  | "contactShop"
  | "cancelOrder"
  | "trackOrder"
  | "review"
  | "complaint"
  | "buyAgain";

type OrderCardAction = {
  label: string;
  kind: OrderCardActionKind;
  tone?: "primary" | "danger" | "muted";
};

type OrderCardActions = {
  left?: OrderCardAction;
  middle?: OrderCardAction;
  right: OrderCardAction;
};

type TabValue = "all" | OrderStatus;

const DEFAULT_DELIVERY_FEE = 15000; // Display fallback only; server computes final fee.

const ORDER_STATUS_SEQUENCE: OrderStatus[] = [
  "delivering",
  "preparing",
  "confirmed",
  "pending",
  "completed",
  "cancelled",
];

const STATUS_CONFIG: Record<OrderStatus, StatusConfig> = {
  pending: {
    label: "Chờ xác nhận",
    cardBorder: "#FFEDD5",
    chipBg: "#FFF7ED",
    chipBorder: "#FED7AA",
    chipText: "#EA580C",
  },
  confirmed: {
    label: "Đã xác nhận",
    cardBorder: "#DBEAFE",
    chipBg: "#EFF6FF",
    chipBorder: "#BFDBFE",
    chipText: "#2563EB",
  },
  preparing: {
    label: "Đang chuẩn bị",
    cardBorder: "#E0E7FF",
    chipBg: "#EEF2FF",
    chipBorder: "#C7D2FE",
    chipText: "#4338CA",
  },
  delivering: {
    label: "Đang giao",
    cardBorder: "#DBEAFE",
    chipBg: "#EFF6FF",
    chipBorder: "#BFDBFE",
    chipText: "#2563EB",
  },
  completed: {
    label: "Hoàn thành",
    cardBorder: "#D1FAE5",
    chipBg: "#ECFDF5",
    chipBorder: "#A7F3D0",
    chipText: "#059669",
  },
  cancelled: {
    label: "Đã hủy",
    cardBorder: "#E5E7EB",
    chipBg: "#F3F4F6",
    chipBorder: "#D1D5DB",
    chipText: "#4B5563",
  },
};

const STATUS_TABS: Array<{ value: TabValue; label: string }> = [
  { value: "all", label: "Tất cả" },
  { value: "pending", label: STATUS_CONFIG.pending.label },
  { value: "confirmed", label: STATUS_CONFIG.confirmed.label },
  { value: "preparing", label: STATUS_CONFIG.preparing.label },
  { value: "delivering", label: STATUS_CONFIG.delivering.label },
  { value: "completed", label: STATUS_CONFIG.completed.label },
  { value: "cancelled", label: STATUS_CONFIG.cancelled.label },
];

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    background: SCREEN_BACKGROUND_GRADIENT,
    padding: `0 ${SCREEN_SIDE_PADDING_PX}`,
  },
  container: {
    width: "100%",
    maxWidth: SCREEN_MAX_WIDTH_PX,
    minHeight: "100vh",
    background: "var(--gp-surface, #FFFFFF)",
    color: "var(--gp-on-surface, #16372b)",
    margin: "0 auto",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    boxShadow: "0px 12px 40px rgba(8, 52, 34, 0.1)",
    fontFamily: "'Inter', sans-serif",
  },
  topNav: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: `18px ${SCREEN_HEADER_PADDING_X} 10px`,
    minHeight: "64px",
    flexShrink: 0,
    background: "var(--gp-surface, #FFFFFF)",
    borderBottom: "1px solid var(--gp-outline, #F3F4F6)",
  },
  headerTitle: {
    fontWeight: 750,
    fontSize: "18px",
    lineHeight: "28px",
    color: "var(--gp-on-surface, #111827)",
    margin: 0,
  },
  backLink: {
    width: "36px",
    height: "36px",
    borderRadius: "10px",
    border: "1px solid var(--gp-outline, transparent)",
    background: "var(--gp-surface-muted, transparent)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "var(--gp-on-surface, #1E1E1E)",
    textDecoration: "none",
  },
  tabsWrap: {
    background: "var(--gp-surface, #FFFFFF)",
    borderBottom: "1px solid var(--gp-outline, #F3F4F6)",
    overflowX: "auto",
    overflowY: "hidden",
    whiteSpace: "nowrap",
    padding: "0 8px",
  },
  tabsRow: {
    display: "inline-flex",
    alignItems: "center",
    minHeight: "46px",
  },
  tabBtn: {
    border: "none",
    background: "transparent",
    padding: "12px 16px",
    fontSize: "14px",
    lineHeight: "20px",
    fontWeight: 500,
    color: "var(--gp-muted-text, #6B7280)",
    cursor: "pointer",
    borderBottom: "2px solid transparent",
  },
  tabBtnActive: {
    color: "var(--gp-accent-text, #4EA96A)",
    fontWeight: 700,
    borderBottom: "2px solid var(--gp-accent, #4EA96A)",
  },
  mainContent: {
    flex: 1,
    padding: `16px ${SCREEN_CONTENT_PADDING_X} 132px`,
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    overflowY: "auto",
    animation: "gpCardReveal 0.3s cubic-bezier(.22, 1, .36, 1) both",
  },
  statusSection: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  sectionTitle: {
    margin: 0,
    fontSize: "13px",
    lineHeight: "18px",
    fontWeight: 700,
    color: "var(--gp-muted-text, #374151)",
    letterSpacing: "0.02em",
  },
  infoText: {
    margin: 0,
    color: "#6B7280",
    textAlign: "center",
    fontSize: "14px",
    lineHeight: "20px",
    padding: "10px 0",
  },
  errorText: {
    margin: 0,
    color: "#B91C1C",
    textAlign: "center",
    fontSize: "14px",
    lineHeight: "20px",
    padding: "10px 0",
  },
  orderList: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  orderCard: {
    borderRadius: "16px",
    border: "1px solid #DBEAFE",
    background: "#FFFFFF",
    boxShadow: "0px 1px 2px rgba(0, 0, 0, 0.05)",
    padding: "16px",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    cursor: "pointer",
  },
  orderTop: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    flexWrap: "wrap",
    paddingBottom: "12px",
    borderBottom: "1px solid #F3F4F6",
  },
  shopWrap: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  shopIcon: {
    width: "16px",
    height: "16px",
    color: "#6B7280",
  },
  shopName: {
    margin: 0,
    fontSize: "14px",
    lineHeight: "20px",
    fontWeight: 700,
    color: "#111827",
  },
  statusBadge: {
    borderRadius: "9999px",
    border: "1px solid #BFDBFE",
    background: "#EFF6FF",
    color: "#2563EB",
    fontSize: "12px",
    lineHeight: "16px",
    fontWeight: 700,
    padding: "4px 10px",
  },
  metaGroup: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
  metaRow: {
    margin: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    fontSize: "12px",
    lineHeight: "16px",
  },
  metaLabel: {
    color: "#6B7280",
    fontWeight: 400,
  },
  metaValue: {
    color: "#111827",
    fontWeight: 500,
    textAlign: "right",
  },
  previewRow: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  previewThumb: {
    width: "48px",
    height: "48px",
    borderRadius: "8px",
    border: "1px solid #E5E7EB",
    background: "#F3F4F6",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "#6B7280",
    fontWeight: 700,
    fontSize: "12px",
    flexShrink: 0,
    objectFit: "cover",
    overflow: "hidden",
  },
  previewSpacer: {
    marginLeft: "auto",
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
  },
  recurringNoticeBanner: {
    borderRadius: "16px",
    background: "linear-gradient(135deg, #FFF7ED 0%, #FFFBEB 100%)",
    border: "1px solid #FCD34D",
    padding: "14px 16px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
    flexWrap: "wrap",
  },
  recurringNoticeTitle: {
    margin: 0,
    fontSize: "15px",
    lineHeight: "22px",
    fontWeight: 800,
    color: "#92400E",
  },
  recurringNoticeText: {
    margin: "4px 0 0 0",
    fontSize: "13px",
    lineHeight: "18px",
    color: "#B45309",
  },
  recurringNoticeBadge: {
    borderRadius: "9999px",
    padding: "6px 10px",
    background: "#FFF7ED",
    border: "1px solid #FDBA74",
    color: "#9A3412",
    fontSize: "12px",
    fontWeight: 700,
    whiteSpace: "nowrap",
  },
  recurringNoticeButton: {
    borderRadius: "12px",
    padding: "10px 14px",
    background: "#F97316",
    color: "#FFFFFF",
    border: "none",
    fontSize: "14px",
    fontWeight: 800,
    cursor: "pointer",
    boxShadow: "0px 8px 16px rgba(249, 115, 22, 0.18)",
  },
  recurringNoticeButtonDisabled: {
    opacity: 0.7,
    cursor: "not-allowed",
  },
  cartSummaryBanner: {
    borderRadius: "16px",
    background: "#F9FAFB",
    border: "1px solid #E5E7EB",
    padding: "14px",
    display: "flex",
    justifyContent: "space-between",
    gap: "12px",
    alignItems: "center",
    flexWrap: "wrap",
  },
  cartSummaryCount: {
    margin: 0,
    fontSize: "18px",
    fontWeight: 800,
    color: "#1A4331",
  },
  cartSummaryLabel: {
    margin: 0,
    fontSize: "13px",
    color: "#6B7280",
  },
  itemActions: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    flexWrap: "wrap",
    marginTop: "10px",
  },
  quantityControl: {
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
    borderRadius: "999px",
    background: "#EAFBF0",
    padding: "6px",
  },
  quantityButton: {
    width: "34px",
    height: "34px",
    borderRadius: "999px",
    border: "1px solid #B7E3C8",
    background: "#FFFFFF",
    color: "#1A4331",
    fontSize: "18px",
    fontWeight: 700,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  quantityValue: {
    minWidth: "32px",
    textAlign: "center",
    fontSize: "14px",
    lineHeight: "20px",
    fontWeight: 700,
    color: "#1E1E1E",
  },
  removeButton: {
    border: "1px solid #FECACA",
    background: "#FEF2F2",
    color: "#B91C1C",
    fontSize: "13px",
    fontWeight: 700,
    cursor: "pointer",
    padding: "10px 12px",
    borderRadius: "12px",
  },
  noteSection: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    borderTop: "1px solid #F3F4F6",
    paddingTop: "10px",
  },
  noteSectionHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
  },
  noteLabel: {
    margin: 0,
    fontSize: "13px",
    lineHeight: "16px",
    fontWeight: 700,
    color: "#4B5563",
  },
  noteSaveButton: {
    border: "1px solid #51B788",
    background: "#51B788",
    color: "#1A4331",
    borderRadius: "12px",
    padding: "10px 14px",
    fontSize: "13px",
    fontWeight: 700,
    cursor: "pointer",
  },
  noteInput: {
    width: "100%",
    boxSizing: "border-box",
    border: "1px solid #E5E7EB",
    background: "#F9FAFB",
    borderRadius: "12px",
    padding: "12px 14px",
    fontSize: "14px",
    lineHeight: "20px",
    color: "#111827",
    outline: "none",
  },
  amountLabel: {
    margin: 0,
    color: "#6B7280",
    fontSize: "10px",
    lineHeight: "15px",
  },
  amountText: {
    margin: 0,
    fontSize: "16px",
    lineHeight: "24px",
    fontWeight: 700,
    color: "#111827",
  },
  actionsRow: {
    borderTop: "1px solid #F9FAFB",
    paddingTop: "12px",
    display: "flex",
    gap: "12px",
  },
  actionButton: {
    flex: 1,
    borderRadius: "14px",
    height: "38px",
    border: "1px solid #D1D5DB",
    background: "#FFFFFF",
    color: "#374151",
    fontSize: "14px",
    lineHeight: "20px",
    fontWeight: 600,
    cursor: "pointer",
  },
  actionButtonPrimary: {
    flex: 1,
    borderRadius: "14px",
    height: "38px",
    border: "1px solid #4EA96A",
    background: "#4EA96A",
    color: "#FFFFFF",
    fontSize: "14px",
    lineHeight: "20px",
    fontWeight: 600,
  },
  actionButtonDanger: {
    flex: 1,
    borderRadius: "14px",
    height: "38px",
    border: "1px solid #FCA5A5",
    background: "#FEF2F2",
    color: "#B91C1C",
    fontSize: "14px",
    lineHeight: "20px",
    fontWeight: 600,
  },
  actionButtonMuted: {
    flex: 1,
    borderRadius: "14px",
    height: "38px",
    background: "#FFFFFF",
    border: "1px solid #D1D5DB",
    color: "#9CA3AF",
    fontSize: "14px",
    lineHeight: "20px",
    fontWeight: 600,
  },
};

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function getVietnamDateKey(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "0000";
  const month = parts.find((part) => part.type === "month")?.value ?? "00";
  const day = parts.find((part) => part.type === "day")?.value ?? "00";

  return `${year}-${month}-${day}`;
}

function toStatus(value: string): OrderStatus {
  if (ORDER_STATUS_SEQUENCE.includes(value as OrderStatus)) {
    return value as OrderStatus;
  }

  return "pending";
}

function buildPreviewTokens(orderId: string, count: number): string[] {
  const seed = orderId
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 6)
    .toUpperCase();
  const tokens = [];

  for (let i = 0; i < Math.min(count, 3); i++) {
    if (i === 2 && count > 3) {
      tokens.push(`+${count - 2}`);
    } else if (seed.length >= (i + 1) * 2) {
      tokens.push(seed.slice(i * 2, (i + 1) * 2));
    } else {
      tokens.push(i === 0 ? "GP" : i === 1 ? "EC" : "+1");
    }
  }

  return tokens;
}

function buildPreviewImages(images: string[]): string[] {
  return images.filter((value) => value.trim().length > 0).slice(0, 3);
}

function getCardActions(status: OrderStatus): OrderCardActions {
  if (status === "pending") {
    return {
      left: { label: "Liên hệ Shop", kind: "contactShop" },
      middle: { label: "Hủy đơn hàng", kind: "cancelOrder", tone: "danger" },
      right: { label: "Theo dõi đơn", kind: "trackOrder", tone: "primary" },
    };
  }

  if (
    status === "confirmed" ||
    status === "preparing" ||
    status === "delivering"
  ) {
    return {
      left: { label: "Liên hệ Shop", kind: "contactShop" },
      right: { label: "Theo dõi đơn", kind: "trackOrder", tone: "primary" },
    };
  }

  if (status === "completed") {
    return {
      left: { label: "Đánh Giá", kind: "review" },
      middle: { label: "Khiếu nại", kind: "complaint" },
      right: { label: "Mua lại", kind: "buyAgain", tone: "primary" },
    };
  }

  return {
    right: { label: "Mua lại", kind: "buyAgain", tone: "primary" },
  };
}

function getActionButtonStyle(action: OrderCardAction): React.CSSProperties {
  if (action.tone === "primary") {
    return { ...styles.actionButton, ...styles.actionButtonPrimary };
  }

  if (action.tone === "danger") {
    return { ...styles.actionButton, ...styles.actionButtonDanger };
  }

  if (action.tone === "muted") {
    return { ...styles.actionButton, ...styles.actionButtonMuted };
  }

  return styles.actionButton;
}

function getStatusGroupLabel(status: OrderStatus): string {
  if (status === "pending") {
    return "Đơn chờ xác nhận";
  }

  if (status === "confirmed") {
    return "Đơn đã xác nhận";
  }

  if (status === "preparing") {
    return "Đơn đang chuẩn bị";
  }

  if (status === "delivering") {
    return "Đơn đang giao";
  }

  if (status === "completed") {
    return "Đơn hoàn thành";
  }

  return "Đơn đã hủy";
}

export default function Orders() {
  const router = useRouter();
  const initialized = useAuthStore((state) => state.initialized);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const storeId = useSelectedStoreId();

  const [mainTab, setMainTab] = useState<MainTab>("cart");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  type SavedAddress = {id:string;label:string;address:string;latitude:number;longitude:number;is_default:boolean};
  const [addressList,setAddressList]=useState<{userId:string;items:SavedAddress[]}>({userId:'',items:[]});
  const [addressChoice,setAddressChoice]=useState<{userId:string;id:string}>({userId:'',id:''});
  const activeUser=user?.user_id??'';
  const savedAddresses=addressList.userId===activeUser?addressList.items:[];
  const chosenAddressId=addressChoice.userId===activeUser?addressChoice.id:'';
  const activeAddress=chosenAddressId==='profile'?undefined:savedAddresses.find(a=>a.id===chosenAddressId)||savedAddresses.find(a=>a.is_default);
  const activeDeliveryAddress=(activeAddress?.address??user?.address??'').trim();
  useEffect(()=>{
    if(!activeUser||!isAuthenticated)return;
    const controller=new AbortController();
    fetch('/api/account/addresses',{cache:'no-store',signal:controller.signal}).then(async r=>r.ok?await r.json():{items:[]}).then(d=>{if(!controller.signal.aborted)setAddressList({userId:activeUser,items:Array.isArray(d.items)?d.items:[]});}).catch(()=>{/* Profile address remains available if the address book is unavailable. */});
    return()=>controller.abort();
  },[activeUser,isAuthenticated]);
  const [cartItems, setCartItems] = useState<CartItemView[]>([]);
  const [cartTotal, setCartTotal] = useState(0);
  // Quote is keyed to the active store/address: stale responses cannot be used for checkout.
  // Do not synchronously set state inside an effect (React 19 lint rule).
  const shippingQuoteKey = JSON.stringify([storeId,activeUser,activeDeliveryAddress,activeAddress?.id,activeAddress?.latitude,activeAddress?.longitude,isAuthenticated]);
  const [shippingState, setShippingState] = useState<{
    key:string;
    quote:{fee:number;distanceKind:string}|null;
    error:string|null;
  }>({key:'',quote:null,error:null});
  const shippingQuote = shippingState.key === shippingQuoteKey ? shippingState.quote : null;
  const shippingQuoteError = shippingState.key === shippingQuoteKey ? shippingState.error : null;
  const deliveryFee = shippingQuote?.fee ?? DEFAULT_DELIVERY_FEE;
  useEffect(() => {
    const address = activeDeliveryAddress;
    if (!storeId || !address || !isAuthenticated) return;
    const controller = new AbortController();
    storeFetch('/api/shipping/quote', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({storeId,deliveryAddress:address,deliveryAddressId:activeAddress?.id}), signal:controller.signal,
    }).then(async response => {
      const result = await response.json() as {fee?:number;distanceKind?:string;error?:string};
      if (!response.ok || typeof result.fee !== 'number' || !Number.isFinite(result.fee) || result.fee < 0)
        throw new Error(result.error || 'Không thể lấy phí vận chuyển');
      return {fee:result.fee,distanceKind:result.distanceKind??'flat_fallback'};
    }).then(quote => {if(!controller.signal.aborted)setShippingState({key:shippingQuoteKey,quote,error:null});})
      .catch(error => {if(!controller.signal.aborted)setShippingState({key:shippingQuoteKey,quote:null,error:error instanceof Error?error.message:'Không thể tính phí vận chuyển'});});
    return () => controller.abort();
  }, [storeId, activeDeliveryAddress, activeAddress?.id, isAuthenticated, shippingQuoteKey]);

  const [cartId, setCartId] = useState<string>("");
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [savingNoteItemId, setSavingNoteItemId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [subscriptions, setSubscriptions] = useState<SubscriptionSummaryItem[]>(
    [],
  );
  const [autoOrdering, setAutoOrdering] = useState(false);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [activeTab, setActiveTab] = useState<TabValue>("all");
  const [cancelTarget, setCancelTarget] = useState<OrderItem | null>(null);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      if (!user?.user_id || !storeId) {
        setCartItems([]);
        setCartTotal(0);
        setOrders([]);
        setSubscriptions([]);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);
      setMessage(null);

      try {
        const [cartResponse, ordersResponse, subscriptionsResponse] =
          await Promise.all([
            storeFetch(`/api/cart?userId=${encodeURIComponent(user.user_id)}`, {
              signal,
              cache: "no-store",
            }),
            storeFetch(
              `/api/orders?userId=${encodeURIComponent(user.user_id)}`,
              {
                signal,
                cache: "no-store",
              },
            ),
            storeFetch(
              `/api/subscriptions?userId=${encodeURIComponent(user.user_id)}`,
              { signal, cache: "no-store" },
            ),
          ]);

        if (!cartResponse.ok) {
          throw new Error("Không thể tải giỏ hàng.");
        }

        if (!ordersResponse.ok) {
          throw new Error("Không thể tải danh sách đơn hàng.");
        }

        const cartData = (await cartResponse.json()) as
          CartResponse | { error?: string };
        const ordersData = (await ordersResponse.json()) as
          OrdersResponse | { error?: string };

        if ("items" in cartData) {
          setCartItems(cartData.items ?? []);
          setCartTotal(cartData.cart_total ?? 0);
          setCartId(cartData.cart_id ?? "");
          setNoteDrafts(
            (cartData.items ?? []).reduce<Record<string, string>>(
              (drafts, item) => {
                drafts[item.cart_item_id] = item.note ?? "";
                return drafts;
              },
              {},
            ),
          );
        }

        if ("items" in ordersData) {
          const nextOrders = ((ordersData as OrdersResponse).items ?? []).map(
            (item) => ({
              ...item,
              status: toStatus(item.status),
            }),
          );
          setOrders(nextOrders);
        }

        if (subscriptionsResponse.ok) {
          const subscriptionsData = (await subscriptionsResponse.json()) as
            SubscriptionListResponse | { error?: string };
          if ("subscriptions" in subscriptionsData) {
            setSubscriptions(subscriptionsData.subscriptions ?? []);
          }
        } else {
          setSubscriptions([]);
        }
      } catch (requestError) {
        if (
          requestError instanceof DOMException &&
          requestError.name === "AbortError"
        ) {
          return;
        }

        setCartItems([]);
        setOrders([]);
        setSubscriptions([]);
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Không thể tải dữ liệu.",
        );
      } finally {
        setLoading(false);
      }
    },
    [user?.user_id, storeId],
  );

  useEffect(() => {
    if (!initialized) {
      return;
    }

    if (!isAuthenticated || !user) {
      router.replace("/login");
      return;
    }

    const controller = new AbortController();
    void loadData(controller.signal);

    return () => {
      controller.abort();
    };
  }, [initialized, isAuthenticated, loadData, router, user]);

  const filteredOrders = useMemo(() => {
    if (activeTab === "all") {
      return orders;
    }

    return orders.filter((item) => item.status === activeTab);
  }, [activeTab, orders]);

  const groupedOrders = useMemo(() => {
    const groups: Record<OrderStatus, OrderItem[]> = {
      pending: [],
      confirmed: [],
      preparing: [],
      delivering: [],
      completed: [],
      cancelled: [],
    };

    filteredOrders.forEach((order) => {
      groups[order.status].push(order);
    });

    return groups;
  }, [filteredOrders]);

  const hasOrders = filteredOrders.length > 0;
  const cartQuantity = useMemo(
    () => cartItems.reduce((total, item) => total + item.quantity, 0),
    [cartItems],
  );
  const dueSubscriptions = useMemo(
    () =>
      subscriptions.filter(
        (item) =>
          item.status === "active" &&
          item.nextDeliveryPreview === getVietnamDateKey(),
      ),
    [subscriptions],
  );

  useEffect(() => {
    setNoteDrafts(
      cartItems.reduce<Record<string, string>>((drafts, item) => {
        drafts[item.cart_item_id] = item.note ?? "";
        return drafts;
      }, {}),
    );
  }, [cartItems]);

  const refreshCart = (nextCart: CartResponse) => {
    setCartItems(nextCart.items ?? []);
    setCartTotal(nextCart.cart_total ?? 0);
    setCartId(nextCart.cart_id ?? "");
    setNoteDrafts(
      (nextCart.items ?? []).reduce<Record<string, string>>((drafts, item) => {
        drafts[item.cart_item_id] = item.note ?? "";
        return drafts;
      }, {}),
    );
  };

  const mutateCart = async (
    request: string,
    init: RequestInit,
    fallbackMessage: string,
  ) => {
    const response = await storeFetch(request, init);
    const data = (await response.json()) as CartResponse | { error?: string };

    if (!response.ok) {
      const responseError =
        typeof data === "object" && data && "error" in data
          ? String(data.error ?? "")
          : "";
      throw new Error(responseError || fallbackMessage);
    }

    refreshCart(data as CartResponse);
  };

  const handleRemoveItem = async (item: CartItemView) => {
    if (!user?.user_id) {
      return;
    }

    setActiveItemId(item.cart_item_id);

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
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể xóa sản phẩm khỏi giỏ hàng.",
      );
    } finally {
      setActiveItemId(null);
    }
  };

  const handleChangeQuantity = async (
    item: CartItemView,
    nextQuantity: number,
  ) => {
    if (!user?.user_id) {
      return;
    }

    if (nextQuantity <= 0) {
      await handleRemoveItem(item);
      return;
    }

    setActiveItemId(item.cart_item_id);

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
        "Không thể cập nhật số lượng sản phẩm.",
      );
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể cập nhật số lượng sản phẩm.",
      );
    } finally {
      setActiveItemId(null);
    }
  };

  const handleSaveNote = async (item: CartItemView) => {
    if (!user?.user_id) {
      return;
    }

    setSavingNoteItemId(item.cart_item_id);

    try {
      await mutateCart(
        "/api/cart/note",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: user.user_id,
            cartItemId: item.cart_item_id,
            note: (noteDrafts[item.cart_item_id] ?? "").trim(),
          }),
        },
        "Không thể lưu ghi chú cho sản phẩm.",
      );
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể lưu ghi chú cho sản phẩm.",
      );
    } finally {
      setSavingNoteItemId(null);
    }
  };

  const flushNote = async (item: CartItemView) => {
    const note = (noteDrafts[item.cart_item_id] ?? "").trim();
    await storeFetch("/api/cart/note", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: user?.user_id,
        cartItemId: item.cart_item_id,
        note,
      }),
    });
  };

  const handleOpenCancelPrompt = (order: OrderItem) => {
    setCancelTarget(order);
  };

  const handleOpenComplaintPage = (orderId: string) => {
    void router.push(`/complaints?orderId=${encodeURIComponent(orderId)}`);
  };

  const handleOpenReviewFromOrder = (orderId: string) => {
    void router.push(`/orders/${encodeURIComponent(orderId)}?mode=review`);
  };

  const handleCloseCancelPrompt = () => {
    if (saving) {
      return;
    }

    setCancelTarget(null);
  };

  const handleConfirmCancelOrder = async () => {
    if (!user?.user_id || !cancelTarget) {
      return;
    }

    setSaving(true);
    setError(null);
    setMessage(null);

    try {
      const response = await storeFetch(
        `/api/orders/${encodeURIComponent(cancelTarget.order_id)}/cancel`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            userId: user.user_id,
            note: "Hủy từ danh sách đơn hàng",
          }),
        },
      );

      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(String(data.error ?? "Không thể hủy đơn hàng."));
      }

      setOrders((current) =>
        current.map((item) =>
          item.order_id === cancelTarget.order_id
            ? {
                ...item,
                status: "cancelled",
                status_label: "Cancelled",
              }
            : item,
        ),
      );
      setMessage(
        `Đã hủy đơn #${cancelTarget.order_id.slice(0, 8).toUpperCase()} thành công.`,
      );
      setCancelTarget(null);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể hủy đơn hàng.",
      );
    } finally {
      setSaving(false);
    }
  };

  const checkoutInFlight = useRef(false);

  const handleCheckout = async () => {
    if (checkoutInFlight.current) return;
    if (!shippingQuote) {setError(shippingQuoteError || "Đang xác nhận phí giao hàng. Hãy thử lại sau.");return;}
    if (!user?.user_id || !cartId || cartItems.length === 0) {
      setError("Giỏ hàng trống hoặc thông tin không đầy đủ.");
      return;
    }

    const deliveryAddress = activeDeliveryAddress;
    if (!deliveryAddress) {
      setError("Vui lòng cập nhật địa chỉ trong hồ sơ trước khi đặt hàng.");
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
      items: cartItems.map((item) => ({
        cart_item_id: item.cart_item_id,
        quantity: item.quantity,
        note: noteDrafts[item.cart_item_id] ?? item.note,
      })),
      deliveryAddress,
      deliveryAddressId:activeAddress?.id,
      deliveryFee: deliveryFee,
      paymentMethod: "cod",
    };
    const idempotencyKey = getCheckoutIdempotencyKey(checkoutContext);
    checkoutInFlight.current = true;
    setSaving(true);
    setError(null);
    setMessage(null);

    let orderConfirmed = false;
    try {
      await Promise.all(cartItems.map(flushNote));
      const response = await storeFetch("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          userId: user.user_id,
          deliveryAddress,
          deliveryAddressId:activeAddress?.id,
          cartId,
          idempotencyKey,
          deliveryFee: deliveryFee,
        }),
      });

      const data = (await response.json()) as
        CreateOrderResponse | { error?: string };
      if (!response.ok) {
        const errorMsg =
          typeof data === "object" && data && "error" in data
            ? String(data.error ?? "")
            : "";
        throw new Error(errorMsg || "Không thể tạo đơn hàng.");
      }

      const orderData = data as CreateOrderResponse;
      clearCheckoutIdempotencyKey(checkoutContext);
      orderConfirmed = true;
      void router.push(`/orders/${orderData.order_id}`);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể tạo đơn hàng.",
      );
    } finally {
      // Block a second checkout until navigation unmounts this page.
      checkoutInFlight.current = orderConfirmed;
      setSaving(false);
    }
  };

  const handleAutoOrderSubscriptions = async () => {
    if (!user?.user_id || dueSubscriptions.length === 0) {
      return;
    }

    setAutoOrdering(true);
    setError(null);
    setMessage(null);

    try {
      let addedCount = 0;
      const failedItems: string[] = [];

      for (const subscription of dueSubscriptions) {
        const response = await storeFetch("/api/cart", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            userId: user.user_id,
            productId: subscription.productId,
            quantity: 1,
          }),
        });

        if (!response.ok) {
          failedItems.push(subscription.subscriptionId);
          continue;
        }

        addedCount += 1;
      }

      setMainTab("cart");
      await loadData();

      if (addedCount > 0) {
        setMessage(
          failedItems.length > 0
            ? `Đã thêm ${addedCount} đơn định kỳ vào giỏ, còn ${failedItems.length} đơn chưa thêm được.`
            : `Đã tự động thêm ${addedCount} đơn định kỳ vào giỏ hàng.`,
        );
      } else {
        setError("Không thể thêm đơn định kỳ vào giỏ hàng.");
      }
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể tự động đặt đơn định kỳ.",
      );
    } finally {
      setAutoOrdering(false);
    }
  };

  const tabs = STATUS_TABS;

  const formatPrice = (value: number): string => {
    return `${new Intl.NumberFormat("vi-VN").format(value)}đ`;
  };

  const renderCartSection = () => (
    <main style={styles.mainContent}>
      {!initialized && (
        <p style={styles.infoText}>Đang kiểm tra phiên đăng nhập...</p>
      )}
      {initialized && isAuthenticated && loading && (
        <p style={styles.infoText}>Đang tải giỏ hàng...</p>
      )}
      {initialized && isAuthenticated && error && (
        <p style={styles.errorText}>{error}</p>
      )}
      {initialized && isAuthenticated && message && (
        <p style={styles.infoText}>{message}</p>
      )}
      {initialized &&
        isAuthenticated &&
        !loading &&
        !error &&
        cartItems.length === 0 && (
          <p style={styles.infoText}>Giỏ hàng của bạn trống.</p>
        )}

      {initialized && isAuthenticated && !loading && cartItems.length > 0 && (
        <div style={styles.orderList}>
          <div style={styles.cartSummaryBanner}>
            <div>
              <p style={styles.cartSummaryLabel}>Số sản phẩm trong giỏ</p>
              <p style={styles.cartSummaryCount}>{cartQuantity}</p>
            </div>
            <p style={{ margin: 0, fontSize: "13px", color: "#6B7280" }}>
              Chỉnh số lượng, xóa hoặc thêm ghi chú ngay tại đây.
            </p>
          </div>
          {cartItems.map((item) => (
            <div
              key={item.cart_item_id}
              style={{
                ...styles.orderCard,
                borderColor: "#DBEAFE",
                display: "flex",
                flexDirection: "row",
                padding: "12px",
                gap: "12px",
              }}
            >
              <Link
                href={`/product-detail/${item.product_id}`}
                style={{ textDecoration: "none" }}
                aria-label={`Xem chi tiết ${item.product_name}`}
              >
                {item.product_image_url ? (
                  <img
                    src={item.product_image_url}
                    alt={item.product_name}
                    style={{
                      width: "80px",
                      height: "80px",
                      borderRadius: "8px",
                      objectFit: "cover",
                      cursor: "pointer",
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: "80px",
                      height: "80px",
                      borderRadius: "8px",
                      background: "#F3F4F6",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "#9CA3AF",
                      cursor: "pointer",
                    }}
                  >
                    No Image
                  </div>
                )}
              </Link>
              <div
                style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                }}
              >
                <div>
                  <Link
                    href={`/product-detail/${item.product_id}`}
                    style={{
                      margin: "0 0 4px 0",
                      fontSize: "14px",
                      fontWeight: 600,
                      color: "#111827",
                      textDecoration: "none",
                      display: "inline-block",
                    }}
                  >
                    {item.product_name}
                  </Link>
                  <p style={{ margin: 0, fontSize: "12px", color: "#6B7280" }}>
                    Số lượng: {item.quantity}
                  </p>
                </div>
                <p
                  style={{
                    margin: 0,
                    fontSize: "14px",
                    fontWeight: 700,
                    color: "#111827",
                  }}
                >
                  {formatPrice(item.subtotal)}
                </p>
                <div style={styles.noteSection}>
                  <div style={styles.noteSectionHeader}>
                    <p style={styles.noteLabel}>Ghi chú cho món hàng</p>
                    <span
                      style={{ margin: 0, fontSize: "12px", color: "#6B7280" }}
                    >
                      Bấm lưu để cập nhật
                    </span>
                  </div>
                  <input
                    type="text"
                    value={noteDrafts[item.cart_item_id] ?? ""}
                    onChange={(event) =>
                      setNoteDrafts((previous) => ({
                        ...previous,
                        [item.cart_item_id]: event.target.value,
                      }))
                    }
                    onBlur={() => void handleSaveNote(item)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void handleSaveNote(item);
                      }
                    }}
                    style={styles.noteInput}
                    placeholder="Thêm ghi chú cho sản phẩm này"
                    disabled={savingNoteItemId === item.cart_item_id}
                  />
                  <div style={styles.itemActions}>
                    <div style={styles.quantityControl}>
                      <button
                        type="button"
                        style={styles.quantityButton}
                        onClick={() =>
                          void handleChangeQuantity(item, item.quantity - 1)
                        }
                        disabled={activeItemId === item.cart_item_id}
                        aria-label={`Giảm số lượng ${item.product_name}`}
                      >
                        -
                      </button>
                      <span style={styles.quantityValue}>{item.quantity}</span>
                      <button
                        type="button"
                        style={styles.quantityButton}
                        onClick={() =>
                          void handleChangeQuantity(item, item.quantity + 1)
                        }
                        disabled={activeItemId === item.cart_item_id}
                        aria-label={`Tăng số lượng ${item.product_name}`}
                      >
                        +
                      </button>
                    </div>
                    <button
                      type="button"
                      style={styles.removeButton}
                      onClick={() => void handleRemoveItem(item)}
                      disabled={activeItemId === item.cart_item_id}
                    >
                      Xóa sản phẩm
                    </button>
                  </div>
                  <button
                    type="button"
                    style={styles.noteSaveButton}
                    onClick={() => void handleSaveNote(item)}
                    disabled={savingNoteItemId === item.cart_item_id}
                  >
                    {savingNoteItemId === item.cart_item_id
                      ? "Đang lưu..."
                      : "Cập nhật ghi chú"}
                  </button>
                </div>
              </div>
            </div>
          ))}

          <div
            style={{
              paddingTop: "16px",
              borderTop: "1px solid #F3F4F6",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "14px",
              }}
            >
              <span style={{ color: "#6B7280" }}>Tị̉n hàng:</span>
              <span style={{ fontWeight: 600, color: "#111827" }}>
                {formatPrice(cartTotal)}
              </span>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "14px",
              }}
            >
              <span style={{ color: "#6B7280" }}>Phí giao hàng:</span>
              <span style={{ fontWeight: 600, color: "#111827" }}>
                {shippingQuote ? formatPrice(deliveryFee) : "Đang tính..."}
              </span>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "16px",
                fontWeight: 700,
                paddingTop: "12px",
                borderTop: "1px solid #E5E7EB",
              }}
            >
              <span>Tổng cộng:</span>
              <span style={{ color: "#4EA96A" }}>
                {shippingQuote ? formatPrice(cartTotal + deliveryFee) : "Đang tính..."}
              </span>
            </div>

            <label className="block text-sm font-semibold">Địa chỉ giao hàng
              <select className="mt-1 w-full rounded-lg border p-2 font-normal" aria-label="Chọn địa chỉ giao hàng" disabled={saving} value={activeAddress?.id??'profile'} onChange={e=>setAddressChoice({userId:activeUser,id:e.target.value})}>
                <option value="profile">Địa chỉ hồ sơ{user?.address?`: ${user.address}`:''}</option>
                {savedAddresses.map(item=><option key={item.id} value={item.id}>{item.label}: {item.address}{item.is_default?' (mặc định)':''}</option>)}
              </select>
            </label>
            <Link className="text-sm text-emerald-700" href="/profile/addresses">Quản lý sổ địa chỉ</Link>
            {shippingQuoteError && <p role="alert" style={{color:"#b91c1c",fontSize:"13px"}}>{shippingQuoteError}</p>}
            {shippingQuote?.distanceKind === "straight_line_estimate" && <p style={{fontSize:"12px",color:"#64748b"}}>Phí tính theo khoảng cách ước tính, không phải lộ trình lái xe chính xác.</p>}
            <button
              type="button"
              style={{
                ...styles.actionButtonPrimary,
                marginTop: "12px",
                height: "100px",
                fontSize: "16px",
                fontWeight: 700,
              }}
              onClick={handleCheckout}
              disabled={saving || !shippingQuote}
            >
              {saving ? "Đang xử lý..." : !shippingQuote ? "Chờ tính phí giao hàng" : "Đặt hàng!"}
            </button>
          </div>
        </div>
      )}
    </main>
  );

  const renderOrdersSection = () => (
    <>
      <section style={styles.tabsWrap}>
        <div style={styles.tabsRow}>
          {tabs.map((tab) => (
            <button
              key={tab.value}
              type="button"
              style={{
                ...styles.tabBtn,
                ...(activeTab === tab.value ? styles.tabBtnActive : {}),
              }}
              onClick={() => setActiveTab(tab.value)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      <main style={styles.mainContent}>
        {!initialized && (
          <p style={styles.infoText}>Đang kiểm tra phiên đăng nhập...</p>
        )}
        {initialized && isAuthenticated && loading && (
          <p style={styles.infoText}>Đang tải đơn hàng...</p>
        )}
        {initialized && isAuthenticated && error && (
          <p style={styles.errorText}>{error}</p>
        )}
        {initialized && isAuthenticated && message && (
          <p style={styles.infoText}>{message}</p>
        )}
        {initialized && isAuthenticated && !loading && !error && !hasOrders && (
          <p style={styles.infoText}>Bạn chưa có đơn hàng nào.</p>
        )}

        {initialized && isAuthenticated && hasOrders && (
          <>
            {ORDER_STATUS_SEQUENCE.map((status) => {
              if (activeTab !== "all" && activeTab !== status) {
                return null;
              }

              const sectionOrders = groupedOrders[status];
              if (sectionOrders.length === 0) {
                return null;
              }

              return (
                <section key={status} style={styles.statusSection}>
                  <h2 style={styles.sectionTitle}>
                    {getStatusGroupLabel(status)}
                  </h2>
                  <div style={styles.orderList}>
                    {sectionOrders.map((order) => renderOrderCard(order))}
                  </div>
                </section>
              );
            })}
          </>
        )}
      </main>
    </>
  );

  const renderOrderCard = (order: OrderItem) => {
    const status = toStatus(order.status);
    const config = STATUS_CONFIG[status];
    const actions = getCardActions(status);
    const previewImages = buildPreviewImages(order.preview_images ?? []);
    const previewTokens = buildPreviewTokens(
      order.order_id,
      previewImages.length,
    );

    return (
      <article
        key={order.order_id}
        style={{
          ...styles.orderCard,
          borderColor: config.cardBorder,
          opacity: status === "cancelled" ? 0.82 : 1,
        }}
        onClick={() => router.push(`/orders/${order.order_id}`)}
      >
        <div style={styles.orderTop}>
          <div style={styles.shopWrap}>
            <svg viewBox="0 0 24 24" fill="none" style={styles.shopIcon}>
              <path
                d="M3 9.5V20h18V9.5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M3 9.5L5.2 4h13.6L21 9.5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M9 13h6"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
            <p style={styles.shopName}>GreenPlus Shop</p>
          </div>
          <span
            style={{
              ...styles.statusBadge,
              background: config.chipBg,
              borderColor: config.chipBorder,
              color: config.chipText,
            }}
          >
            {config.label}
          </span>
        </div>

        <div style={styles.metaGroup}>
          <p style={styles.metaRow}>
            <span style={styles.metaLabel}>Mã đơn:</span>
            <span style={styles.metaValue}>
              #{order.order_id.slice(0, 8).toUpperCase()}
            </span>
          </p>
          <p style={styles.metaRow}>
            <span style={styles.metaLabel}>Đặt lúc:</span>
            <span style={styles.metaValue}>
              {formatDateTime(order.order_date)}
            </span>
          </p>
        </div>

        <div style={styles.previewRow}>
          {previewImages.map((imageUrl, index) => {
            const fallbackToken = previewTokens[index] ?? "GP";

            if (!imageUrl) {
              return (
                <div
                  key={`${order.order_id}-fallback-${index}`}
                  style={styles.previewThumb}
                >
                  {fallbackToken}
                </div>
              );
            }

            return (
              <img
                key={`${order.order_id}-img-${index}`}
                src={imageUrl}
                alt={`Sản phẩm ${index + 1}`}
                style={styles.previewThumb}
              />
            );
          })}
          <div style={styles.previewSpacer}>
            <p style={styles.amountLabel}>Tổng tiền</p>
            <p style={styles.amountText}>{formatPrice(order.total_amount)}</p>
          </div>
        </div>

        <div style={styles.actionsRow}>
          {actions.left ? (
            <button
              type="button"
              style={getActionButtonStyle(actions.left)}
              onClick={(event) => {
                event.stopPropagation();
                if (actions.left?.kind === "contactShop") {
                  void router.push(
                    `/orders/${encodeURIComponent(order.order_id)}?mode=contact`,
                  );
                  return;
                }

                if (actions.left?.kind === "review") {
                  handleOpenReviewFromOrder(order.order_id);
                  return;
                }

                if (actions.left?.kind === "cancelOrder") {
                  handleOpenCancelPrompt(order);
                }
              }}
            >
              {actions.left.label}
            </button>
          ) : null}

          {actions.middle ? (
            <button
              type="button"
              style={getActionButtonStyle(actions.middle)}
              onClick={(event) => {
                event.stopPropagation();
                const middleAction = actions.middle;

                if (!middleAction) {
                  return;
                }

                if (middleAction.kind === "cancelOrder") {
                  handleOpenCancelPrompt(order);
                }

                if (middleAction.kind === "complaint") {
                  handleOpenComplaintPage(order.order_id);
                }
              }}
            >
              {actions.middle.label}
            </button>
          ) : null}
          <button
            type="button"
            style={{
              ...getActionButtonStyle(actions.right),
              flex: 1,
            }}
            onClick={(event) => {
              event.stopPropagation();
              if (actions.right.kind === "trackOrder") {
                void router.push(
                  `/orders/${encodeURIComponent(order.order_id)}?mode=track`,
                );
                return;
              }

              if (actions.right.kind === "buyAgain") {
                void router.push("/dashboard");
                return;
              }

              if (actions.right.kind === "review") {
                handleOpenReviewFromOrder(order.order_id);
                return;
              }

              if (actions.right.kind === "complaint") {
                handleOpenComplaintPage(order.order_id);
              }
            }}
          >
            {actions.right.label}
          </button>
        </div>
      </article>
    );
  };

  return (
    <div style={styles.page}>
      <div style={styles.container}>
        <header style={styles.topNav}>
          <Link
            href="/dashboard"
            style={styles.backLink}
            aria-label="Quay lại dashboard"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
              <path
                d="M15 18L9 12L15 6"
                stroke="#1E1E1E"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Link>
          <h1 style={styles.headerTitle}>
            {mainTab === "cart" ? "Giỏ hàng" : "Đơn hàng"}
          </h1>
          <div style={{ width: "24px" }} />
        </header>

        <CommerceStorePicker />

        <section style={styles.tabsWrap}>
          <div style={styles.tabsRow}>
            <button
              type="button"
              style={{
                ...styles.tabBtn,
                ...(mainTab === "cart" ? styles.tabBtnActive : {}),
              }}
              onClick={() => setMainTab("cart")}
            >
              Giỏ Hàng
            </button>
            <button
              type="button"
              style={{
                ...styles.tabBtn,
                ...(mainTab === "orders" ? styles.tabBtnActive : {}),
              }}
              onClick={() => setMainTab("orders")}
            >
              Đơn Hàng
            </button>
          </div>
        </section>

        <section
          style={{
            margin: "12px 16px 0",
            padding: "14px 16px",
            borderRadius: "16px",
            border: "1px solid #BBF7D0",
            background: "linear-gradient(135deg, #ECFDF5 0%, #F0FDF4 100%)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            flexWrap: "wrap",
          }}
        >
          <div>
            <p
              style={{
                margin: 0,
                fontSize: "15px",
                fontWeight: 700,
                color: "#1A4331",
              }}
            >
              Đơn đặt định kỳ
            </p>
            <p style={{ margin: 0, fontSize: "13px", color: "#166534" }}>
              Quản lý lịch giao, trạng thái và hủy các đơn mua lặp lại của bạn.
            </p>
          </div>
          <Link
            href="/subscriptions"
            style={{
              padding: "10px 14px",
              borderRadius: "12px",
              background: "#51B788",
              color: "#FFFFFF",
              fontSize: "14px",
              fontWeight: 700,
              textDecoration: "none",
              whiteSpace: "nowrap",
            }}
          >
            Mở quản lý
          </Link>
        </section>

        {dueSubscriptions.length > 0 ? (
          <section
            style={{
              margin: "12px 16px 0",
              padding: "14px 16px",
              borderRadius: "16px",
              border: "1px solid #FCD34D",
              background: "linear-gradient(135deg, #FFF7ED 0%, #FFFBEB 100%)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <div>
              <p
                style={{
                  margin: 0,
                  fontSize: "15px",
                  fontWeight: 800,
                  color: "#92400E",
                }}
              >
                Có đơn định kỳ đến hạn hôm nay
              </p>
              <p
                style={{
                  margin: "4px 0 0 0",
                  fontSize: "13px",
                  color: "#B45309",
                }}
              >
                Bạn có {dueSubscriptions.length} đơn định kỳ đã đến lịch giao.
                Bấm Auto đặt để thêm toàn bộ vào giỏ hàng ngay.
              </p>
            </div>
            <div style={styles.buttonRow}>
              <span style={styles.recurringNoticeBadge}>
                {dueSubscriptions.length} đơn chờ
              </span>
              <button
                type="button"
                style={{
                  ...styles.recurringNoticeButton,
                  ...(autoOrdering ? styles.recurringNoticeButtonDisabled : {}),
                }}
                onClick={() => void handleAutoOrderSubscriptions()}
                disabled={autoOrdering}
              >
                {autoOrdering ? "Đang thêm..." : "Auto đặt"}
              </button>
            </div>
          </section>
        ) : null}

        {mainTab === "cart" ? renderCartSection() : renderOrdersSection()}

        <ConfirmationDialog
          open={Boolean(cancelTarget)}
          title="Xác nhận hủy đơn hàng"
          message={
            cancelTarget
              ? `Bạn có chắc muốn hủy đơn #${cancelTarget.order_id.slice(0, 8).toUpperCase()}? Hành động này sẽ cập nhật trạng thái đơn và thanh toán.`
              : ""
          }
          confirmLabel="Hủy đơn"
          cancelLabel="Giữ lại"
          confirmTone="danger"
          busy={saving}
          onCancel={handleCloseCancelPrompt}
          onConfirm={() => void handleConfirmCancelOrder()}
        />

        <NavigationBar />
      </div>
    </div>
  );
}
