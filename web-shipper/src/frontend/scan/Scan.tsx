"use client";

import { useEffect, useRef, useState, useLayoutEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { orderSupportHref, supportId } from "../../lib/support-navigation.mjs";
import dynamic from "next/dynamic";
import {
  AlertCircle,
  Camera,
  CameraOff,
  ClipboardList,
  ImagePlus,
  LoaderCircle,
  MapPin,
  MessageCircle,
  Navigation2,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import ShipperShell from "../shared/ShipperShell";
import Modal from "../shared/Modal";
import StatusBadge from "../shared/StatusBadge";
import type { Delivery } from "../../lib/delivery-types";
import { parseOrderCode } from "../../lib/scan-helpers.mjs";
import useQrCamera from "./useQrCamera";
import { decodeQrPhoto } from "./qr-decoder";
import styles from "./Scan.module.css";

const DeliveryMapPanel = dynamic(() => import("../map/DeliveryMapPanel"), {
  ssr: false,
  loading: () => (
    <div role="status" className={styles.feedback}>
      <LoaderCircle size={18} className="animate-spin" /> Đang mở bản đồ…
    </div>
  ),
});
const money = (value: number) =>
  new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(value);

export default function ScanScreen({
  initialOrderId = "",
}: {
  initialOrderId?: string;
}) {
  const router = useRouter();
  const {
    video,
    state: cameraState,
    error: cameraError,
    start: startCamera,
    stop: stopCamera,
    clearError: clearCameraError,
  } = useQrCamera();
  const fileInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  const operation = useRef(0);
  const locked = useRef(false);
  const request = useRef<AbortController | null>(null);
  const [code, setCode] = useState("");
  const [result, setResult] = useState<Delivery | null>(null);
  const [mapOrder, setMapOrder] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"photo" | "lookup" | null>(null);
  const restoreLookup = useRef<((code: string) => Promise<void>) | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      operation.current += 1;
      request.current?.abort();
      locked.current = false;
    };
  }, []);
  useEffect(() => {
    if (supportId(initialOrderId)) void restoreLookup.current?.(initialOrderId);
  }, [initialOrderId]);
  function begin(kind: "photo" | "lookup") {
    if (locked.current) return null;
    locked.current = true;
    stopCamera();
    clearCameraError();
    setError("");
    setBusy(kind);
    return ++operation.current;
  }
  const current = (id: number) => mounted.current && id === operation.current;
  function finish(id: number) {
    if (!current(id)) return;
    locked.current = false;
    setBusy(null);
    request.current = null;
  }
  function cancel() {
    operation.current += 1;
    request.current?.abort();
    request.current = null;
    locked.current = false;
    setBusy(null);
  }
  async function findOrder(value: string, id: number) {
    const orderId = parseOrderCode(value);
    if (!orderId)
      throw new Error(
        "Mã chưa hợp lệ. Hãy dùng mã đơn đầy đủ; không dùng mã rút gọn hoặc đường dẫn.",
      );
    if (!current(id)) return;
    setCode(orderId);
    setBusy("lookup");
    setResult(null);
    const controller = new AbortController();
    request.current = controller;
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch("/api/shipper/deliveries", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!current(id)) return;
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const data = await response.json();
      if (!current(id)) return;
      if (!response.ok)
        throw new Error(
          data.error || "Chưa tải được đơn hàng. Hãy thử tra cứu lại.",
        );
      const items: Delivery[] = Array.isArray(data.items) ? data.items : [];
      const found = items.find(
        (item) => item.order_id.toLowerCase() === orderId.toLowerCase(),
      );
      if (!found)
        throw new Error(
          "Không tìm thấy đơn được phân công cho bạn với mã này. Hãy kiểm tra lại mã đầy đủ.",
        );
      setResult(found);
    } catch (e) {
      if (controller.signal.aborted && current(id))
        throw new Error("Tra cứu quá lâu. Hãy kiểm tra kết nối rồi thử lại.");
      throw e;
    } finally {
      clearTimeout(timeout);
    }
  }
  async function lookup(value: string) {
    const id = begin("lookup");
    if (id === null) return;
    try {
      await findOrder(value, id);
    } catch (e) {
      if (current(id))
        setError(
          e instanceof Error
            ? e.message
            : "Không tra cứu được đơn hàng. Hãy thử lại.",
        );
    } finally {
      finish(id);
    }
  }
  useLayoutEffect(() => {
    restoreLookup.current = lookup;
  });
  async function scanPhoto(file: File | undefined) {
    if (!file) return;
    const id = begin("photo");
    if (id === null) return;
    try {
      if (!file.type.startsWith("image/") || file.size > 8 * 1024 * 1024)
        throw new Error("Hãy chọn ảnh QR, tối đa 8 MB.");
      const value = await decodeQrPhoto(file);
      if (!current(id)) return;
      if (!value)
        throw new Error(
          "Chưa đọc được mã QR trong ảnh. Hãy chọn ảnh rõ nét hơn hoặc nhập mã bên dưới.",
        );
      await findOrder(value, id);
    } catch (e) {
      if (current(id))
        setError(
          e instanceof Error
            ? e.message
            : "Không đọc được ảnh. Hãy thử ảnh PNG/JPEG hoặc nhập mã.",
        );
    } finally {
      finish(id);
    }
  }
  const feedback = error;
  const cameraOn = cameraState !== "off";
  return (
    <ShipperShell
      title="Tra cứu mã đơn"
      description="Quét QR hoặc nhập mã của đơn hàng được phân công"
      icon="scan"
    >
      <div className={styles.layout}>
        <section className={styles.card} aria-labelledby="scan-camera-title">
          <div className={styles.sectionHeading}>
            <span className={styles.icon}>
              <Camera size={20} aria-hidden="true" />
            </span>
            <div>
              <h2 id="scan-camera-title">Quét QR đơn hàng</h2>
              <p>Đưa mã vào khung, giữ thiết bị ổn định.</p>
            </div>
          </div>
          <div
            className={`${styles.preview} ${cameraOn ? styles.previewActive : ""}`}
          >
            <video
              ref={video}
              playsInline
              muted
              aria-label="Hình ảnh camera quét QR"
              hidden={cameraState !== "scanning"}
            />
            {cameraState !== "scanning" && (
              <div className={styles.cameraPlaceholder}>
                {cameraState === "requesting" ? (
                  <LoaderCircle
                    size={28}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <CameraOff size={28} aria-hidden="true" />
                )}
                <span role="status">
                  {cameraState === "requesting"
                    ? "Đang chờ quyền camera…"
                    : "Camera đang tắt"}
                </span>
              </div>
            )}
            {cameraState === "scanning" && (
              <>
                <span className={styles.scanFrame} aria-hidden="true" />
                <span className={styles.scanHint}>
                  Đang quét · Căn mã QR trong khung
                </span>
              </>
            )}
          </div>
          <div className={styles.cameraActions}>
            <button
              type="button"
              className={styles.primary}
              disabled={busy !== null}
              onClick={() => {
                if (cameraOn) stopCamera();
                else {
                  setError("");
                  void startCamera((value) => void lookup(value));
                }
              }}
            >
              {cameraOn ? (
                <CameraOff size={18} aria-hidden="true" />
              ) : (
                <Camera size={18} aria-hidden="true" />
              )}
              {cameraState === "requesting"
                ? "Hủy bật camera"
                : cameraState === "scanning"
                  ? "Tắt camera"
                  : "Bật camera"}
            </button>
            <button
              type="button"
              className={styles.secondary}
              disabled={busy !== null}
              onClick={() => {
                stopCamera();
                fileInput.current?.click();
              }}
            >
              <ImagePlus size={18} aria-hidden="true" /> Chọn ảnh QR
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              className="sr-only"
              tabIndex={-1}
              aria-label="Chọn ảnh mã QR"
              disabled={busy !== null}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                void scanPhoto(file);
              }}
            />
          </div>
          <p className={styles.privacy}>
            Camera chỉ bật khi bạn chọn. Ảnh được đọc trên thiết bị, không tải
            lên máy chủ.
          </p>
          {cameraError && (
            <div className={`${styles.feedback} ${styles.error}`} role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              <p>{cameraError}</p>
            </div>
          )}
        </section>
        <section className={styles.card} aria-labelledby="scan-manual-title">
          <div className={styles.sectionHeading}>
            <span className={styles.icon}>
              <Search size={20} aria-hidden="true" />
            </span>
            <div>
              <h2 id="scan-manual-title">Nhập mã đơn</h2>
              <p>Dùng khi không tiện quét QR.</p>
            </div>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void lookup(code);
            }}
          >
            <label className={styles.label} htmlFor="shipper-order-code">
              Mã đơn đầy đủ
            </label>
            <div className={styles.inputWrap}>
              <input
                ref={codeInput}
                id="shipper-order-code"
                value={code}
                disabled={busy !== null}
                onChange={(e) => setCode(e.target.value)}
                maxLength={128}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="search"
                aria-describedby="scan-code-hint"
                placeholder="Nhập hoặc dán mã đơn hàng"
              />
              {code && (
                <button
                  type="button"
                  disabled={busy !== null}
                  aria-label="Xóa mã đã nhập"
                  onClick={() => {
                    setCode("");
                    setError("");
                    clearCameraError();
                    codeInput.current?.focus();
                  }}
                >
                  <X size={17} aria-hidden="true" />
                </button>
              )}
            </div>
            <p id="scan-code-hint" className={styles.hint}>
              Sao chép mã đầy đủ từ đơn được phân công.
            </p>
            <button
              type="submit"
              className={styles.primary}
              disabled={busy !== null || !code.trim()}
            >
              <Search size={18} aria-hidden="true" /> Tra cứu đơn hàng
            </button>
          </form>
          {(feedback || busy) && (
            <div
              className={`${styles.feedback} ${feedback ? styles.error : ""}`}
              role={feedback ? "alert" : "status"}
            >
              {feedback ? (
                <AlertCircle size={18} aria-hidden="true" />
              ) : (
                <LoaderCircle
                  size={18}
                  className="animate-spin"
                  aria-hidden="true"
                />
              )}
              <p>
                {feedback ||
                  (busy === "photo"
                    ? "Đang đọc ảnh QR…"
                    : "Đang tra cứu đơn hàng…")}
              </p>
              {busy && (
                <button
                  type="button"
                  className={styles.cancel}
                  onClick={cancel}
                >
                  Hủy
                </button>
              )}
            </div>
          )}
          <p className={styles.scope}>
            <ShieldCheck size={17} aria-hidden="true" /> Chỉ hiển thị đơn được
            phân công cho bạn. Tra cứu không thay đổi trạng thái đơn.
          </p>
        </section>
      </div>
      {result && !mapOrder && (
        <Modal
          title="Chi tiết đơn tra cứu"
          description={`Đơn #${result.order_id.slice(0, 8)}`}
          icon={ClipboardList}
          onClose={() => setResult(null)}
          footer={
            <>
              <button
                type="button"
                className="gp-secondary-button"
                onClick={() => {
                  setResult(null);
                  codeInput.current?.focus();
                }}
              >
                Đóng
              </button>
              <button
                type="button"
                className="gp-primary-button"
                onClick={() => setMapOrder(result.order_id)}
              >
                <Navigation2 size={17} aria-hidden="true" /> Bản đồ
              </button>
            </>
          }
        >
          <div className={styles.resultStatus}>
            <span>Trạng thái giao hàng</span>
            <StatusBadge status={result.status} />
          </div>
          <dl className={styles.resultDetails}>
            <div>
              <dt>Mã đơn đầy đủ</dt>
              <dd className={styles.fullCode}>{result.order_id}</dd>
            </div>
            <div>
              <dt>
                <MapPin size={16} aria-hidden="true" /> Khách hàng & địa chỉ
                giao
              </dt>
              <dd>
                {result.customer_name}
                <p>{result.delivery_address || "Chưa có địa chỉ giao hàng"}</p>
              </dd>
            </div>
            <div>
              <dt>Giá trị đơn</dt>
              <dd>{money(result.total_amount)}</dd>
            </div>
          </dl>
          <p className={styles.hint}>
            Giá trị đơn không phải xác nhận số tiền đã thu.
          </p>
          {result.store_id && (
            <Link
              className={styles.contactLink}
              prefetch={false}
              href={orderSupportHref(
                result.order_id,
                result.store_id,
                `/scan?orderId=${result.order_id}`,
              )}
            >
              <MessageCircle size={17} />
              Nhắn về đơn này
            </Link>
          )}
        </Modal>
      )}
      {mapOrder && (
        <DeliveryMapPanel
          key={mapOrder}
          orderId={mapOrder}
          statusVersion={result?.status}
          returnTo={`/scan?orderId=${mapOrder}`}
          onClose={() => setMapOrder(null)}
        />
      )}
    </ShipperShell>
  );
}
