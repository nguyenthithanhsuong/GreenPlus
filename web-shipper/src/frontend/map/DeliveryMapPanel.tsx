"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { orderSupportHref } from "../../lib/support-navigation.mjs";
import {
  AlertCircle,
  Bike,
  Car,
  Check,
  ChevronDown,
  Copy,
  Crosshair,
  Info,
  LoaderCircle,
  LocateFixed,
  MapPin,
  MapPinned,
  MessageCircle,
  Navigation2,
  Phone,
  RotateCcw,
  Store,
  X,
} from "lucide-react";
import Modal from "../shared/Modal";
import StatusBadge from "../shared/StatusBadge";
import type { DeliveryStatus } from "../../lib/delivery-types";
import {
  validPoint,
  googleMapsNavigationUrl,
  deliveryNavigationTarget,
  type GeoPoint,
  type NavigationMode,
} from "../../lib/map-helpers.mjs";
import styles from "./DeliveryMapPanel.module.css";

const MapCanvas = dynamic(() => import("./MapCanvas"), {
  ssr: false,
  loading: () => (
    <div className={styles.mapLoading}>
      <LoaderCircle size={20} className="animate-spin" /> Đang mở bản đồ…
    </div>
  ),
});
type MapDetails = {
  orderId: string;
  storeId: string;
  status: DeliveryStatus;
  pickupWarning: string | null;
  pickup: GeoPoint | null;
  dropoff: GeoPoint | null;
  storeName: string;
  storeAddress: string;
  deliveryAddress: string;
  customerName: string;
  customerPhone: string | null;
  storePhone: string | null;
  note: string | null;
  totalAmount: number | null;
};
const preferenceKey = "gp-shipper-navigation-mode";
const phoneHref = (phone: string | null) =>
  phone && /^\+?[\d ().-]{7,22}$/.test(phone)
    ? `tel:${phone.replace(/[^\d+]/g, "")}`
    : null;
const money = (amount: number) =>
  new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(amount);

export default function DeliveryMapPanel({
  orderId,
  statusVersion,
  inline = false,
  returnTo = "/",
  onClose,
}: {
  orderId: string;
  statusVersion?: DeliveryStatus;
  inline?: boolean;
  returnTo?: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const [details, setDetails] = useState<MapDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const [pickup, setPickup] = useState<GeoPoint | null>(null);
  const [dropoff, setDropoff] = useState<GeoPoint | null>(null);
  const [temporaryPickup, setTemporaryPickup] = useState(false);
  const [temporaryDropoff, setTemporaryDropoff] = useState(false);
  const [temporaryConfirmed, setTemporaryConfirmed] = useState(false);
  const [picking, setPicking] = useState<"pickup" | "dropoff" | null>(null);
  const [gps, setGps] = useState<GeoPoint | null>(null);
  const [gpsState, setGpsState] = useState<"off" | "locating" | "active">(
    "off",
  );
  const [gpsError, setGpsError] = useState("");
  const [focusRequest, setFocusRequest] = useState(0);
  const [vehicle, setVehicle] = useState<NavigationMode>("two-wheeler");
  const [message, setMessage] = useState("");
  const watchRef = useRef<number | null>(null);
  const gpsGeneration = useRef(0);
  const mapFrame = useRef<HTMLDivElement>(null);

  const stopGps = useCallback(() => {
    gpsGeneration.current += 1;
    if (watchRef.current !== null && navigator.geolocation)
      navigator.geolocation.clearWatch(watchRef.current);
    watchRef.current = null;
    setGpsState("off");
    setGps(null);
  }, []);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(preferenceKey);
      if (saved === "driving" || saved === "two-wheeler") setVehicle(saved);
    } catch {
      /* Optional preference. */
    }
    const onHidden = () => {
      if (document.hidden) stopGps();
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      gpsGeneration.current += 1;
      if (watchRef.current !== null && navigator.geolocation)
        navigator.geolocation.clearWatch(watchRef.current);
    };
  }, [stopGps]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setDetails(null);
    setLoadError("");
    setPickup(null);
    setDropoff(null);
    setTemporaryPickup(false);
    setTemporaryDropoff(false);
    setTemporaryConfirmed(false);
    setPicking(null);
    setMessage("");
    stopGps();
    setGpsError("");
    async function load() {
      try {
        const response = await fetch(
          `/api/shipper/deliveries/${encodeURIComponent(orderId)}/map`,
          { cache: "no-store", signal: controller.signal },
        );
        const body = await response.json();
        if (!response.ok)
          throw new Error(body.error || "Không tải được thông tin vị trí");
        if (
          body.orderId !== orderId ||
          !["assigned", "picked_up", "delivering", "delivered"].includes(
            body.status,
          )
        )
          throw new Error("Thông tin đơn giao không hợp lệ. Hãy tải lại.");
        if (!controller.signal.aborted) {
          setDetails(body);
          setPickup(validPoint(body.pickup) ? body.pickup : null);
          setDropoff(validPoint(body.dropoff) ? body.dropoff : null);
        }
      } catch (error) {
        if (!controller.signal.aborted)
          setLoadError(
            error instanceof Error ? error.message : "Không tải được vị trí",
          );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [orderId, statusVersion, reload, stopGps]);

  function toggleGps() {
    if (watchRef.current !== null) {
      stopGps();
      return;
    }
    if (!navigator.geolocation) {
      setGpsError(
        "Trình duyệt không hỗ trợ GPS. Bạn vẫn có thể mở Google Maps để chỉ đường.",
      );
      return;
    }
    setGpsError("");
    setGpsState("locating");
    const generation = ++gpsGeneration.current;
    let firstFix = true;
    watchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        if (generation !== gpsGeneration.current) return;
        const point = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        };
        if (!validPoint(point)) {
          setGpsError("Thiết bị trả về vị trí không hợp lệ.");
          stopGps();
          return;
        }
        setGps(point);
        setGpsState("active");
        if (firstFix) {
          setFocusRequest((n) => n + 1);
          firstFix = false;
        }
      },
      (error) => {
        if (generation !== gpsGeneration.current) return;
        setGpsError(
          error.code === 1
            ? "Chưa được cấp quyền GPS. Bạn vẫn có thể mở chỉ đường bằng Google Maps."
            : "Chưa lấy được vị trí. Hãy kiểm tra định vị của thiết bị rồi thử lại.",
        );
        stopGps();
      },
      { enableHighAccuracy: true, timeout: 16000, maximumAge: 8000 },
    );
  }
  function pick(point: GeoPoint) {
    if (!validPoint(point) || !picking) return;
    if (picking === "pickup") {
      setPickup(point);
      setTemporaryPickup(true);
    } else {
      setDropoff(point);
      setTemporaryDropoff(true);
    }
    setTemporaryConfirmed(false);
    setPicking(null);
  }
  function beginPick(kind: "pickup" | "dropoff") {
    setPicking(kind);
    mapFrame.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }
  function resetPins() {
    setPickup(details && validPoint(details.pickup) ? details.pickup : null);
    setDropoff(details && validPoint(details.dropoff) ? details.dropoff : null);
    setTemporaryPickup(false);
    setTemporaryDropoff(false);
    setTemporaryConfirmed(false);
    setPicking(null);
  }
  function chooseVehicle(mode: NavigationMode) {
    setVehicle(mode);
    try {
      localStorage.setItem(preferenceKey, mode);
    } catch {
      /* Keep the in-memory selection. */
    }
  }
  async function copyAddress(address: string) {
    try {
      await navigator.clipboard.writeText(address);
      setMessage("Đã sao chép địa chỉ.");
    } catch {
      setMessage(
        "Chưa sao chép được. Bạn có thể chọn và sao chép địa chỉ đang hiển thị.",
      );
    }
  }
  const target = deliveryNavigationTarget(details?.status);
  const destination =
    target === "pickup" ? pickup : target === "dropoff" ? dropoff : null;
  const targetTemporary =
    target === "pickup"
      ? temporaryPickup
      : target === "dropoff"
        ? temporaryDropoff
        : false;
  const navigationUrl =
    destination && (!targetTemporary || temporaryConfirmed)
      ? googleMapsNavigationUrl(destination, null, { travelMode: vehicle })
      : null;
  const previewUrl =
    pickup && dropoff
      ? googleMapsNavigationUrl(dropoff, pickup, {
          travelMode: vehicle,
          navigate: false,
        })
      : null;
  const footer = details && (
    <div className={styles.navigation}>
      <fieldset className={styles.vehicle}>
        <legend className="sr-only">Phương tiện chỉ đường</legend>
        <span aria-hidden="true">Phương tiện</span>
        <button
          type="button"
          aria-pressed={vehicle === "two-wheeler"}
          onClick={() => chooseVehicle("two-wheeler")}
        >
          <Bike size={17} aria-hidden="true" /> Xe máy
        </button>
        <button
          type="button"
          aria-pressed={vehicle === "driving"}
          onClick={() => chooseVehicle("driving")}
        >
          <Car size={17} aria-hidden="true" /> Ô tô
        </button>
      </fieldset>
      {target ? (
        navigationUrl ? (
          <a
            className={styles.navigate}
            href={navigationUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Navigation2 size={19} aria-hidden="true" /> Chỉ đường tới{" "}
            {target === "pickup" ? "cửa hàng" : "khách"}
          </a>
        ) : (
          <button type="button" className={styles.navigate} disabled>
            <Navigation2 size={19} aria-hidden="true" />
            {destination
              ? "Xác nhận ghim tạm để chỉ đường"
              : "Chưa có tọa độ điểm đến"}
          </button>
        )
      ) : (
        <p className={styles.history}>
          <Check size={17} aria-hidden="true" /> Đơn đã giao · Xem lại vị trí
        </p>
      )}
      {target && (
        <p className={styles.navigationHint}>
          Mở Google Maps · Đi từ vị trí thiết bị
        </p>
      )}
    </div>
  );
  const content = loading ? (
    <div role="status" className={styles.loading}>
      <LoaderCircle size={22} className="animate-spin" /> Đang tải vị trí đơn
      hàng…
    </div>
  ) : !details ? (
    <div className={styles.loadFailure}>
      <p role="alert">{loadError || "Không có thông tin vị trí."}</p>
      <button
        type="button"
        className={styles.secondary}
        onClick={() => setReload((n) => n + 1)}
      >
        Thử lại
      </button>
    </div>
  ) : (
    <div className={styles.content}>
      <div className={styles.destination}>
        <div className={styles.destinationMeta}>
          <span>
            {target === "pickup"
              ? "Đến lấy hàng"
              : target === "dropoff"
                ? "Giao tới khách"
                : "Lịch sử giao hàng"}
          </span>
          <StatusBadge status={details.status} />
        </div>
        <h3>
          {target === "pickup" ? details.storeName : details.customerName}
        </h3>
        <p>
          {target === "pickup"
            ? details.storeAddress
            : details.deliveryAddress || "Chưa có địa chỉ giao hàng"}
        </p>
        {target &&
          phoneHref(
            target === "pickup" ? details.storePhone : details.customerPhone,
          ) && (
            <a
              className={styles.quickCall}
              href={phoneHref(
                target === "pickup"
                  ? details.storePhone
                  : details.customerPhone,
              )!}
            >
              <Phone size={17} aria-hidden="true" /> Gọi{" "}
              {target === "pickup" ? "cửa hàng" : "khách"}
            </a>
          )}
      </div>
      <Link
        href={orderSupportHref(details.orderId, details.storeId, returnTo)}
        prefetch={false}
        className={styles.contactLink}
      >
        <MessageCircle size={17} aria-hidden="true" />
        Nhắn về đơn này
      </Link>
      {targetTemporary && (
        <label className={styles.temporaryNotice}>
          <input
            type="checkbox"
            checked={temporaryConfirmed}
            onChange={(e) => setTemporaryConfirmed(e.target.checked)}
          />
          <span>
            Dùng ghim tạm này để chỉ đường. Địa chỉ trong đơn vẫn giữ nguyên.
          </span>
        </label>
      )}
      {(details.pickupWarning || !details.pickup || !details.dropoff) && (
        <div role="status" className={styles.warning}>
          <AlertCircle size={17} aria-hidden="true" />
          <div>
            {details.pickupWarning && <p>{details.pickupWarning}</p>}
            {!details.pickup && !details.pickupWarning && (
              <p>Cửa hàng chưa lưu tọa độ. Hãy xác minh điểm lấy.</p>
            )}
            {!details.dropoff && (
              <p>
                Đơn chưa lưu tọa độ giao. Hãy xác minh với khách trước khi dùng
                ghim tạm.
              </p>
            )}
          </div>
        </div>
      )}
      <div className={styles.mapFrame} ref={mapFrame}>
        <MapCanvas
          key={orderId}
          pickup={pickup}
          dropoff={dropoff}
          gps={gps}
          picking={picking}
          onPick={pick}
          road={null}
          temporaryPickup={temporaryPickup}
          temporaryDropoff={temporaryDropoff}
          focusRequest={focusRequest}
        />
        {picking && (
          <div className={styles.pickHint} role="status">
            Chạm bản đồ để ghim{" "}
            {picking === "pickup" ? "điểm lấy" : "điểm giao"} tạm
            <button type="button" onClick={() => setPicking(null)}>
              Hủy
            </button>
          </div>
        )}
      </div>
      <div className={styles.legend}>
        <span>
          <b className={styles.pickupLabel}>A</b> Lấy hàng
          {temporaryPickup ? " · tạm" : ""}
        </span>
        <span>
          <b className={styles.dropoffLabel}>B</b> Giao hàng
          {temporaryDropoff ? " · tạm" : ""}
        </span>
        <span>Chấm xanh: GPS</span>
      </div>
      {!pickup && !dropoff && !gps && (
        <p className={styles.fallback}>
          Khung nhìn mặc định TP.HCM · Chưa có vị trí của đơn.
        </p>
      )}
      <details className={styles.disclosure}>
        <summary>
          <Store size={17} aria-hidden="true" /> Điểm lấy & điểm giao{" "}
          <ChevronDown size={17} aria-hidden="true" />
        </summary>
        <div className={styles.stopList}>
          {(
            [
              {
                kind: "pickup",
                name: details.storeName,
                address: details.storeAddress,
                phone: details.storePhone,
              },
              {
                kind: "dropoff",
                name: details.customerName,
                address: details.deliveryAddress,
                phone: details.customerPhone,
              },
            ] as const
          ).map((stop) => (
            <section key={stop.kind} className={styles.stop}>
              <span
                className={
                  stop.kind === "pickup"
                    ? styles.pickupLabel
                    : styles.dropoffLabel
                }
              >
                {stop.kind === "pickup" ? "A" : "B"}
              </span>
              <div>
                <h4>{stop.name}</h4>
                <p>{stop.address || "Chưa có địa chỉ"}</p>
                <div className={styles.stopActions}>
                  {phoneHref(stop.phone) && (
                    <a href={phoneHref(stop.phone)!}>
                      <Phone size={15} aria-hidden="true" /> Gọi{" "}
                      {stop.kind === "pickup" ? "cửa hàng" : "khách"}
                    </a>
                  )}
                  {stop.address && (
                    <button
                      type="button"
                      onClick={() => void copyAddress(stop.address)}
                    >
                      <Copy size={15} aria-hidden="true" /> Sao chép
                    </button>
                  )}
                </div>
              </div>
            </section>
          ))}
          {details.note && (
            <div className={styles.note}>
              <strong>Ghi chú đơn hàng</strong>
              <p>{details.note}</p>
            </div>
          )}
          {details.totalAmount !== null && (
            <p className={styles.orderValue}>
              Giá trị đơn <strong>{money(Number(details.totalAmount))}</strong>
            </p>
          )}
        </div>
      </details>
      <details className={styles.disclosure}>
        <summary>
          <Crosshair size={17} aria-hidden="true" /> Tùy chọn bản đồ{" "}
          <ChevronDown size={17} aria-hidden="true" />
        </summary>
        <div className={styles.tools}>
          <button
            type="button"
            className={styles.secondary}
            aria-pressed={gpsState !== "off"}
            onClick={toggleGps}
          >
            <LocateFixed size={17} aria-hidden="true" />
            {gpsState === "off"
              ? "Bật GPS"
              : gpsState === "locating"
                ? "Đang định vị · Tắt"
                : "Tắt GPS"}
          </button>
          {gps && (
            <button
              type="button"
              className={styles.secondary}
              onClick={() => setFocusRequest((n) => n + 1)}
            >
              <LocateFixed size={17} aria-hidden="true" /> Vị trí của tôi
            </button>
          )}
          <button
            type="button"
            className={styles.secondary}
            aria-pressed={picking === "pickup"}
            onClick={() => beginPick("pickup")}
          >
            <Store size={17} aria-hidden="true" /> Ghim điểm lấy tạm
          </button>
          <button
            type="button"
            className={styles.secondary}
            aria-pressed={picking === "dropoff"}
            onClick={() => beginPick("dropoff")}
          >
            <MapPin size={17} aria-hidden="true" /> Ghim điểm giao tạm
          </button>
          {(temporaryPickup || temporaryDropoff || picking) && (
            <button
              type="button"
              className={styles.secondary}
              onClick={resetPins}
            >
              <RotateCcw size={17} aria-hidden="true" /> Khôi phục tọa độ gốc
            </button>
          )}
          {previewUrl && (
            <a
              className={styles.secondary}
              href={previewUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MapPinned size={17} aria-hidden="true" /> Xem tuyến cửa hàng →
              khách{temporaryPickup || temporaryDropoff ? " (ghim tạm)" : ""}
            </a>
          )}
        </div>
        {gpsError && (
          <p role="alert" className={styles.warning}>
            {gpsError}
          </p>
        )}
        <p className={styles.explanation}>
          GPS chỉ dùng khi mở bản đồ này và tự tắt khi chuyển ứng dụng. Ghim tạm
          không lưu vào đơn hàng.
        </p>
        <details className={styles.coordinates}>
          <summary>Thông tin vị trí đã lưu</summary>
          <dl>
            <dt>Mã đơn</dt>
            <dd>{details.orderId}</dd>
            <dt>Cửa hàng</dt>
            <dd>{details.storeId}</dd>
            <dt>Điểm lấy</dt>
            <dd>
              {details.pickup
                ? `${details.pickup.lat}, ${details.pickup.lng}`
                : "Chưa có tọa độ"}
            </dd>
            <dt>Điểm giao</dt>
            <dd>
              {details.dropoff
                ? `${details.dropoff.lat}, ${details.dropoff.lng}`
                : "Chưa có tọa độ"}
            </dd>
          </dl>
        </details>
      </details>
      {message && (
        <p role="status" className={styles.explanation}>
          {message}
        </p>
      )}
      <p className={styles.explanation}>
        <Info size={15} aria-hidden="true" /> Bản đồ hiển thị vị trí. Google
        Maps xử lý tuyến đường và vị trí thiết bị khi bạn mở chỉ đường.
      </p>
    </div>
  );
  if (inline)
    return (
      <section className={styles.inline} aria-labelledby={titleId}>
        <header className={styles.inlineHeader}>
          <div>
            <h2 id={titleId}>Bản đồ giao hàng</h2>
            <p>Đơn #{orderId.slice(0, 8)}</p>
          </div>
          <button
            type="button"
            className={styles.close}
            aria-label="Đóng bản đồ"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </header>
        <div className={styles.inlineBody}>{content}</div>
        {footer && <footer className={styles.inlineFooter}>{footer}</footer>}
      </section>
    );
  return (
    <Modal
      title="Bản đồ giao hàng"
      description={`Đơn #${orderId.slice(0, 8)}`}
      icon={MapPinned}
      onClose={onClose}
      layout="map"
      wide
      footer={footer}
    >
      {content}
    </Modal>
  );
}
