"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  AlertCircle,
  CalendarCheck2,
  CheckCheck,
  CheckCircle2,
  Copy,
  Clock3,
  Info,
  LoaderCircle,
  MapPin,
  MessageCircle,
  Navigation2,
  PackageCheck,
  RefreshCw,
  Truck,
  UserRound,
} from "lucide-react";
import ShipperShell from "../shared/ShipperShell";
import Modal from "../shared/Modal";
import StatusBadge from "../shared/StatusBadge";
import type { Delivery } from "../../lib/delivery-types";
import { orderDeliveries } from "../../lib/delivery-order.mjs";
import { orderSupportHref, supportId } from "../../lib/support-navigation.mjs";
import styles from "./Dashboard.module.css";
import { clearSharedPosition, useDeliverySharing } from "../map/useDeliverySharing";
import MultiStopNavigation from "../map/MultiStopNavigation";

const DeliveryMapPanel = dynamic(() => import("../map/DeliveryMapPanel"), {
  ssr: false,
});
type Tab = "assigned" | "in_progress" | "delivered";
const nextStatus: Record<Delivery["status"], Delivery["status"] | null> = {
  assigned: "picked_up",
  picked_up: "delivering",
  delivering: "delivered",
  delivered: null,
};
const actionLabel: Record<Delivery["status"], string> = {
  assigned: "Xác nhận đã lấy hàng",
  picked_up: "Bắt đầu giao",
  delivering: "Giao thành công",
  delivered: "Đã giao",
};
const tabs = [
  { key: "assigned", label: "Chờ lấy", icon: Clock3 },
  { key: "in_progress", label: "Đang thực hiện", icon: Truck },
  { key: "delivered", label: "Lịch sử", icon: CheckCheck },
] as const;
const money = (value: number) =>
  new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(value);
const isTab = (value: string | null): value is Tab =>
  tabs.some((tab) => tab.key === value);
const desktopQuery = "(min-width: 1200px)";
const subscribeDesktop = (callback: () => void) => {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
};
const desktopSnapshot = () => window.matchMedia(desktopQuery).matches;
const serverDesktopSnapshot = () => false;

export default function Dashboard() {
  const desktop = useSyncExternalStore(
    subscribeDesktop,
    desktopSnapshot,
    serverDesktopSnapshot,
  );
  const router = useRouter();
  const id = useId();
  const [items, setItems] = useState<Delivery[]>([]);
  const [sharing, setSharing] = useState<{ orderId: string; storeId?: string | null } | null>(null);
  const tracking = useDeliverySharing(
    sharing && items.some(row => row.order_id === sharing.orderId && row.status === "delivering") ? sharing : null,
    () => setSharing(null),
  );
  const itemsRef = useRef<Delivery[]>([]);
  const readController = useRef<AbortController | null>(null);
  const readVersion = useRef(0);
  const mounted = useRef(false);
  const mutationInFlight = useRef(false);
  const [adminPreview, setAdminPreview] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<Tab>("assigned");
  const tabButtons = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const [mapOrder, setMapOrder] = useState<string | null>(null);
  const mapTrigger = useRef<HTMLButtonElement | null>(null);
  const [confirmDelivery, setConfirmDelivery] = useState<Delivery | null>(null);
  const [confirmationError, setConfirmationError] = useState("");
  const [confirmationBlocked, setConfirmationBlocked] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (readController.current || mutationInFlight.current) return;
      const controller = new AbortController();
      readController.current = controller;
      const version = ++readVersion.current;
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const [auth, list] = await Promise.all([
          fetch("/api/auth/me", {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/api/shipper/deliveries", {
            cache: "no-store",
            signal: controller.signal,
          }),
        ]);
        if (!mounted.current || version !== readVersion.current) return;
        if (auth.status === 401 || list.status === 401) {
          router.replace("/login");
          return;
        }
        const [profile, data] = await Promise.all([auth.json(), list.json()]);
        if (!mounted.current || version !== readVersion.current) return;
        if (!auth.ok || !list.ok)
          throw new Error(
            data.error || profile.error || "Không tải được danh sách giao hàng",
          );
        if (!Array.isArray(data.items))
          throw new Error(
            "Dữ liệu danh sách giao hàng không hợp lệ. Vui lòng tải lại.",
          );
        setAdminPreview(profile.user?.role_name === "admin");
        itemsRef.current = data.items;
        setItems(data.items);
        setHasLoaded(true);
        setLoadError("");
      } catch (error) {
        if (
          !mounted.current ||
          controller.signal.aborted ||
          version !== readVersion.current
        )
          return;
        setLoadError(
          error instanceof Error ? error.message : "Không tải được đơn hàng",
        );
      } finally {
        if (mounted.current && version === readVersion.current) {
          readController.current = null;
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [router],
  );

  useEffect(() => {
    mounted.current = true;
    const restoreTab = () => {
      const params = new URLSearchParams(window.location.search);
      const saved = params.get("tab");
      setTab(isTab(saved) ? saved : "assigned");
      setMapOrder(supportId(params.get("map")) ? params.get("map") : null);
    };
    restoreTab();
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, 20000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("popstate", restoreTab);
    return () => {
      mounted.current = false;
      readVersion.current += 1;
      readController.current?.abort();
      readController.current = null;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("popstate", restoreTab);
    };
  }, [load]);

  function selectTab(key: Tab) {
    setTab(key);
    setMapOrder(null);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", key);
    url.searchParams.delete("map");
    window.history.replaceState(
      null,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }
  async function copyOrderCode(orderId: string) {
    try {
      await navigator.clipboard.writeText(orderId);
      if (mounted.current)
        setNotice(`Đã sao chép mã đầy đủ của đơn #${orderId.slice(0, 8)}.`);
    } catch {
      if (mounted.current)
        setNotice(`Chưa sao chép tự động được. Mã đơn đầy đủ: ${orderId}`);
    }
  }
  function navigateTabs(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft")
      next = (index + tabs.length - 1) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    selectTab(tabs[next].key);
    tabButtons.current[tabs[next].key]?.focus();
  }

  async function advance(item: Delivery, confirmed = false) {
    if (adminPreview || mutationInFlight.current) return;
    const current = itemsRef.current.find(
      (entry) => entry.order_id === item.order_id,
    );
    if (!current || current.status !== item.status) {
      const message =
        "Trạng thái đơn đã thay đổi. Hãy kiểm tra lại trước khi xác nhận.";
      if (confirmed) {
        setConfirmationError(message);
        setConfirmationBlocked(true);
      } else setActionError(message);
      void load(true);
      return;
    }
    const next = nextStatus[current.status];
    if (!next) return;
    if (next === "delivered" && !confirmed) {
      setConfirmationError("");
      setConfirmationBlocked(false);
      setConfirmDelivery(current);
      return;
    }
    mutationInFlight.current = true;
    // An older list response must never undo the status returned by this write.
    readVersion.current += 1;
    readController.current?.abort();
    readController.current = null;
    setRefreshing(false);
    setBusyId(current.order_id);
    setActionError("");
    setConfirmationError("");
    setNotice("");
    let failed = false;
    try {
      const response = await fetch(
        `/api/shipper/deliveries/${encodeURIComponent(current.order_id)}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ currentStatus: current.status, status: next }),
        },
      );
      const data = await response.json();
      if (!mounted.current) return;
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) {
        if (confirmed && response.status === 409) setConfirmationBlocked(true);
        throw new Error(
          data.error || "Không cập nhật được đơn. Vui lòng thử lại.",
        );
      }
      if (
        data.order_id !== current.order_id ||
        data.delivery_id !== current.delivery_id ||
        data.status !== next
      ) {
        throw new Error(
          "Chưa xác minh được kết quả cập nhật. Hãy tải lại danh sách trước khi thao tác tiếp.",
        );
      }
      itemsRef.current = itemsRef.current.map((entry) =>
        entry.order_id === current.order_id ? data : entry,
      );
      setItems(itemsRef.current);
      setConfirmDelivery(null);
      setNotice(
        `${next === "picked_up" ? "Đã xác nhận lấy hàng" : next === "delivering" ? "Đã bắt đầu giao" : "Đã xác nhận giao thành công"} đơn #${current.order_id.slice(0, 8)} · ${current.customer_name}.`,
      );
      // A successful transition may remove the focused card from its current tab.
      requestAnimationFrame(() => {
        if (mounted.current && document.activeElement === document.body) {
          const selected = new URLSearchParams(window.location.search).get(
            "tab",
          );
          tabButtons.current[isTab(selected) ? selected : "assigned"]?.focus({
            preventScroll: true,
          });
        }
      });
    } catch (error) {
      failed = true;
      if (mounted.current) {
        const message =
          error instanceof Error
            ? error.message
            : "Cập nhật thất bại. Vui lòng thử lại.";
        if (confirmed) setConfirmationError(message);
        else setActionError(message);
      }
    } finally {
      mutationInFlight.current = false;
      if (mounted.current) {
        setBusyId(null);
        if (failed) void load(true);
      }
    }
  }

  const counts = {
    assigned: items.filter((item) => item.status === "assigned").length,
    in_progress: items.filter(
      (item) => item.status === "picked_up" || item.status === "delivering",
    ).length,
    delivered: items.filter((item) => item.status === "delivered").length,
  };
  const visible = orderDeliveries(
    items.filter((item) =>
      tab === "assigned"
        ? item.status === "assigned"
        : tab === "delivered"
          ? item.status === "delivered"
          : item.status === "picked_up" || item.status === "delivering",
    ),
    tab === "delivered",
  );
  const initialPending = !hasLoaded && (loading || refreshing);
  const pendingCount = counts.assigned + counts.in_progress;
  const latestConfirmation = confirmDelivery
    ? items.find((item) => item.order_id === confirmDelivery.order_id)
    : null;
  const confirmationChanged =
    !!confirmDelivery && latestConfirmation?.status !== "delivering";
  const mapDelivery = items.find((item) => item.order_id === mapOrder);
  useEffect(() => {
    if (sharing && (adminPreview || !items.some(row => row.order_id === sharing.orderId && row.status === "delivering"))) {
      setSharing(null);
    }
  }, [adminPreview, items, sharing]);
  useEffect(() => {
    if (!hasLoaded) return;
    const id = window.location.hash.slice(1);
    if (!/^order-[0-9a-f-]{36}$/i.test(id)) return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(id);
      target?.scrollIntoView({ block: "center" });
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [hasLoaded, tab]);

  return (
    <ShipperShell
      title="Đơn giao của tôi"
      description="Theo dõi và xử lý các đơn hàng được phân công"
      icon="orders"
      summary={<>

                {initialPending ? (
                  "Đang tải đơn được phân công…"
                ) : !hasLoaded ? (
                  "Chưa tải được danh sách"
                ) : adminPreview ? (
                  "Chế độ xem Shipper"
                ) : pendingCount > 0 ? (
                  <>
                    <strong>{pendingCount}</strong> đơn cần xử lý
                  </>
                ) : (
                  "Chưa có đơn cần xử lý"
                )}

      </>}
      action={
        <>
            <details className={styles.listInfo}>
              <summary aria-label="Thông tin hiển thị danh sách" title="Thông tin hiển thị danh sách">
                <Info size={18} aria-hidden="true" />
              </summary>
              <div className={styles.listInfoContent}>
              <p>Thống kê trong tối đa 100 đơn gần nhất.</p>
              <p>
                {tab === "delivered"
                  ? "Lần giao gần nhất trước."
                  : "Đơn đặt trước hiển thị trước."}
              </p>
              </div>
            </details>
        <button
          type="button"
          onClick={() => {
            setActionError("");
            void load(true);
          }}
          disabled={loading || refreshing || busyId !== null}
          className={`gp-icon-button ${styles.refreshButton}`}
          aria-label="Tải lại danh sách"
        >
          <RefreshCw
            size={18}
            className={refreshing ? "animate-spin" : ""}
            aria-hidden="true"
          />
        </button>
        </>
      }
    >
      <div
        className={`${styles.workspace} ${desktop && mapOrder ? styles.withMap : ""}`}
      >
        <div className={styles.dashboard} data-gp-shipper-tasks>
          {!adminPreview && <MultiStopNavigation orders={items} currentFix={sharing ? tracking.fix : null} />}
          {sharing && (
            <section className={styles.readOnly} aria-label="Chia sẻ vị trí">
              <p role="status">Đơn #{sharing.orderId.slice(0, 8)} · {{
                locating: "Đang định vị", sending: "Đang xác nhận với máy chủ", live: "Đang chia sẻ",
                stale: "Vị trí chưa được cập nhật", poor: "Độ chính xác thấp", denied: "Không có quyền GPS hoặc kết nối bảo mật",
                offline: "Mất kết nối", paused: "Tạm dừng",
              }[tracking.status]}</p>
              {tracking.fix && <p>Độ chính xác ±{Math.round(tracking.fix.accuracy)} m · {new Date(tracking.fix.capturedAt).toLocaleTimeString("vi-VN")}</p>}
              {tracking.acknowledged && <p>Máy chủ đã xác nhận lúc {new Date(tracking.acknowledged).toLocaleTimeString("vi-VN")}</p>}
              <button type="button" onClick={() => {
                setSharing(null);
                void clearSharedPosition(sharing).then(cleared => {
                  if (!cleared) setNotice("Đã tắt GPS. Vị trí cuối sẽ tự hết hạn.");
                });
              }}>Dừng chia sẻ vị trí</button>
            </section>
          )}
          {adminPreview && (
            <p role="status" className={styles.readOnly}>
              Admin chỉ xem giao diện; không có quyền nhận hoặc cập nhật đơn
              giao.
            </p>
          )}
          <section aria-label="Danh sách đơn hàng">
            <div
              className={styles.tabs}
              role="tablist"
              aria-label="Lọc trạng thái đơn"
            >
              {tabs.map(({ key, label, icon: Icon }, index) => (
                <button
                  key={key}
                  ref={(element) => {
                    tabButtons.current[key] = element;
                  }}
                  type="button"
                  role="tab"
                  id={`${id}-${key}`}
                  aria-selected={tab === key}
                  aria-controls={`${id}-panel`}
                  tabIndex={tab === key ? 0 : -1}
                  className={`${styles.tab} ${tab === key ? styles.activeTab : ""}`}
                  onClick={() => selectTab(key)}
                  onKeyDown={(event) => navigateTabs(event, index)}
                >
                  <Icon
                    size={16}
                    className={styles.tabIcon}
                    aria-hidden="true"
                  />
                  <span>{label}</span>
                  <span className={styles.count}>
                    {hasLoaded ? counts[key] : "—"}
                  </span>
                </button>
              ))}
            </div>
            {loadError && (
              <div role="alert" className={styles.error}>
                <AlertCircle size={18} aria-hidden="true" />
                <div>
                  <p>{loadError}</p>
                  {hasLoaded && (
                    <p className={styles.errorHint}>
                      Đang giữ dữ liệu lần tải trước; số liệu có thể chưa được
                      cập nhật.
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  className={styles.retry}
                  disabled={refreshing || busyId !== null}
                  onClick={() => void load(true)}
                >
                  Thử lại
                </button>
              </div>
            )}
            {actionError && (
              <div role="alert" className={styles.error}>
                <AlertCircle size={18} aria-hidden="true" />
                <p>{actionError}</p>
              </div>
            )}
            {notice && (
              <p role="status" className={styles.success}>
                <CheckCircle2 size={18} aria-hidden="true" />
                {notice}
              </p>
            )}
            <div
              role="tabpanel"
              id={`${id}-panel`}
              aria-labelledby={`${id}-${tab}`}
              aria-busy={initialPending}
              className={styles.panel}
            >
              {initialPending ? (
                <div className={styles.loading} role="status">
                  <div className={styles.skeleton} aria-hidden="true" />
                  <LoaderCircle
                    size={20}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                  <p>Đang tải danh sách giao hàng…</p>
                </div>
              ) : !hasLoaded ? (
                <div className={styles.empty}>
                  <span className={styles.emptyIcon}>
                    <AlertCircle size={24} aria-hidden="true" />
                  </span>
                  <h3>Chưa thể hiển thị đơn giao</h3>
                  <p>Hãy tải lại để xem các đơn được phân công.</p>
                </div>
              ) : visible.length === 0 ? (
                <div className={styles.empty}>
                  <span className={styles.emptyIcon}>
                    <CalendarCheck2 size={24} aria-hidden="true" />
                  </span>
                  <h3>
                    {tab === "delivered"
                      ? "Chưa có lịch sử giao hàng"
                      : tab === "assigned"
                        ? "Chưa có đơn chờ lấy"
                        : "Chưa có đơn đang giao"}
                  </h3>
                  <p>
                    {tab === "delivered"
                      ? "Các đơn đã giao trong danh sách được tải sẽ hiển thị tại đây."
                      : "Đơn được phân công hoặc đổi trạng thái sẽ hiển thị tại đây."}
                  </p>
                </div>
              ) : (
                <ul className={styles.taskList}>
                  {visible.map((item) => (
                    <li key={item.delivery_id}>
                      <article
                        id={`order-${item.order_id}`}
                        tabIndex={-1}
                        className={`${styles.taskCard} ${mapOrder === item.order_id ? styles.selectedCard : ""}`}
                        data-status={item.status}
                        aria-label={`Đơn #${item.order_id.slice(0, 8)} · ${item.customer_name}`}
                      >
                        <div className={styles.cardHeader}>
                          <h3 title={item.order_id}>
                            <button
                              type="button"
                              className={styles.copyCode}
                              aria-label={`Sao chép mã đầy đủ của đơn #${item.order_id.slice(0, 8)}`}
                              onClick={() => void copyOrderCode(item.order_id)}
                            >
                              Đơn <span>#{item.order_id.slice(0, 8)}</span>
                              <Copy size={14} aria-hidden="true" />
                            </button>
                          </h3>
                          <StatusBadge status={item.status} />
                        </div>
                        <div className={styles.cardBody}>
                          <p className={styles.recipient}>
                            <UserRound size={17} aria-hidden="true" />
                            {item.customer_name}
                          </p>
                          <div className={styles.address}>
                            <span className={styles.addressLabel}>
                              <MapPin size={15} aria-hidden="true" />
                              Địa chỉ giao
                            </span>
                            <p>
                              {item.delivery_address ||
                                "Chưa có địa chỉ giao hàng"}
                            </p>
                          </div>
                          <p className={styles.value}>
                            Giá trị đơn{" "}
                            <strong>{money(item.total_amount)}</strong>
                          </p>
                        </div>
                        {!adminPreview && item.store_id && (
                          <Link
                            className={styles.contactLink}
                            prefetch={false}
                            href={orderSupportHref(
                              item.order_id,
                              item.store_id,
                              `/?tab=${tab}#order-${item.order_id}`,
                            )}
                          >
                            <MessageCircle size={17} aria-hidden="true" />
                            Nhắn về đơn này
                          </Link>
                        )}
                        <div className={styles.cardActions}>
                          {item.status === "delivering" && !adminPreview && !sharing && (
                            <button type="button" className={styles.mapButton} onClick={() => setSharing({
                              orderId: item.order_id, storeId: item.store_id,
                            })}>
                              Chia sẻ vị trí khi giao
                            </button>
                          )}
                          <button
                            type="button"
                            className={styles.mapButton}
                            disabled={adminPreview}
                            aria-label={`Bản đồ đơn #${item.order_id.slice(0, 8)}`}
                            aria-expanded={mapOrder === item.order_id}
                            onClick={(event) => {
                              mapTrigger.current = event.currentTarget;
                              setMapOrder(item.order_id);
                              const url = new URL(window.location.href);
                              url.searchParams.set("map", item.order_id);
                              window.history.replaceState(
                                null,
                                "",
                                url.pathname + url.search + url.hash,
                              );
                            }}
                          >
                            <Navigation2 size={17} aria-hidden="true" />
                            Bản đồ
                          </button>
                          {nextStatus[item.status] && !adminPreview && (
                            <button
                              type="button"
                              disabled={busyId !== null}
                              onClick={() => void advance(item)}
                              className={styles.primaryButton}
                            >
                              {busyId === item.order_id ? (
                                <LoaderCircle
                                  size={17}
                                  className="animate-spin"
                                  aria-hidden="true"
                                />
                              ) : item.status === "delivering" ? (
                                <CheckCircle2 size={17} aria-hidden="true" />
                              ) : (
                                <PackageCheck size={17} aria-hidden="true" />
                              )}
                              {busyId === item.order_id
                                ? "Đang cập nhật…"
                                : actionLabel[item.status]}
                            </button>
                          )}
                        </div>
                      </article>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
        {mapOrder && mapDelivery && (
          <DeliveryMapPanel
            key={mapOrder}
            orderId={mapOrder}
            sharedFix={sharing?.orderId === mapOrder ? tracking.fix : null}
            statusVersion={mapDelivery?.status}
            returnTo={`/?tab=${tab}&map=${mapOrder}#order-${mapOrder}`}
            inline={desktop}
            onClose={() => {
              setMapOrder(null);
              const url = new URL(window.location.href);
              url.searchParams.delete("map");
              window.history.replaceState(
                null,
                "",
                url.pathname + url.search + url.hash,
              );
              requestAnimationFrame(() =>
                mapTrigger.current?.focus({ preventScroll: true }),
              );
            }}
          />
        )}
      </div>
      {confirmDelivery && (
        <Modal
          title="Xác nhận giao hàng"
          description="Kiểm tra đúng đơn trước khi hoàn tất"
          icon={CheckCircle2}
          onClose={() => {
            if (!mutationInFlight.current) setConfirmDelivery(null);
          }}
          footer={
            <>
              <button
                type="button"
                className="gp-secondary-button"
                disabled={busyId !== null}
                onClick={() => setConfirmDelivery(null)}
              >
                Hủy
              </button>
              <button
                type="button"
                className="gp-primary-button"
                disabled={
                  busyId !== null ||
                  confirmationBlocked ||
                  confirmationChanged ||
                  adminPreview
                }
                onClick={() => void advance(confirmDelivery, true)}
              >
                {busyId !== null ? (
                  <LoaderCircle
                    size={16}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2 size={16} aria-hidden="true" />
                )}
                {busyId !== null ? "Đang xác nhận…" : "Xác nhận đã giao"}
              </button>
            </>
          }
        >
          <div className={styles.confirmSummary}>
            <span className={styles.confirmCode}>
              Đơn #{confirmDelivery.order_id}
            </span>
            <p className={styles.confirmRecipient}>
              {confirmDelivery.customer_name}
            </p>
            <p className={styles.confirmAddress}>
              {confirmDelivery.delivery_address || "Chưa có địa chỉ giao hàng"}
            </p>
            <p className={styles.value}>
              Giá trị đơn <strong>{money(confirmDelivery.total_amount)}</strong>
            </p>
          </div>
          <p className={styles.confirmHint}>
            Chỉ xác nhận khi bạn đã giao đơn hàng thành công cho khách.
          </p>
          {(confirmationError || confirmationChanged) && (
            <p role="alert" className={styles.error}>
              <AlertCircle size={18} aria-hidden="true" />
              {confirmationError ||
                "Trạng thái đơn đã thay đổi. Hãy đóng hộp thoại và kiểm tra lại danh sách."}
            </p>
          )}
          {confirmationBlocked && (
            <p className={styles.confirmHint}>
              Hãy đóng hộp thoại và kiểm tra lại trạng thái đơn trước khi thao
              tác tiếp.
            </p>
          )}
        </Modal>
      )}
    </ShipperShell>
  );
}
