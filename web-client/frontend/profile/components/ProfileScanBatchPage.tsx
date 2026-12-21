"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import jsQR from "jsqr";
import NavigationBar from "../../dashboard/components/NavigationBar";
import typography from "./CustomerProfileUtilities.module.css";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import {
  SCREEN_BACKGROUND_GRADIENT,
  SCREEN_CONTENT_PADDING_X,
  SCREEN_MAX_WIDTH_PX,
  SCREEN_SIDE_PADDING_PX,
} from "../../shared/screen.styles";

type BatchOriginResult = {
  product_id: string;
  product_name: string;
  image_url: string | null;
  supplier_name: string | null;
  production_location: string | null;
  harvest_date: string;
  expire_date: string;
  certification: string | null;
  batch_number: string;
};

type BarcodeResult = {
  rawValue?: string;
};

type QrDetector = {
  detect: (source: HTMLVideoElement | ImageBitmap) => Promise<BarcodeResult[]>;
};

function decodeWithJsQr(imageData: ImageData): string {
  const parsed = jsQR(imageData.data, imageData.width, imageData.height);
  return parsed?.data?.trim() ?? "";
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100dvh",
    background: SCREEN_BACKGROUND_GRADIENT,
    padding: `0 ${SCREEN_SIDE_PADDING_PX}`,
  },
  container: {
    width: "100%",
    maxWidth: SCREEN_MAX_WIDTH_PX,
    minHeight: "100dvh",
    background: "var(--gp-canvas)",
    color: "var(--gp-on-surface)",
    margin: "0 auto",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    fontFamily: "var(--gp-font-sans)",
  },
  mainContent: {
    flex: 1,
    padding: `20px ${SCREEN_CONTENT_PADDING_X} 120px`,
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
    gap: "20px",
    alignItems: "start",
  },
  scannerSection: {
    borderRadius: "var(--gp-radius-card)",
    border: "1px solid var(--gp-outline)",
    background: "var(--gp-surface)",
    padding: "20px",
    display: "flex",
    flexDirection: "column",
    gap: "14px",
  },
  sectionTitle: {
    margin: 0,
    fontSize: "var(--gp-customer-type-account-section-size)",
    fontWeight: "var(--gp-customer-type-heading-weight)",
    color: "var(--gp-on-surface)",
  },
  sectionHint: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-13)",
    color: "var(--gp-muted-text)",
    lineHeight: "20px",
  },
  scanControls: {
    display: "flex",
    flexWrap: "wrap",
    gap: "10px",
  },
  scanButton: {
    border: "none",
    borderRadius: "12px",
    background: "var(--gp-primary)",
    color: "var(--gp-on-primary)",
    fontWeight: "var(--gp-customer-type-button-weight)",
    fontSize: "var(--gp-customer-type-size-13-5)",
    minHeight: "44px",
    padding: "0 18px",
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
  },
  scanButtonAlt: {
    border: "1px solid var(--gp-outline)",
    borderRadius: "12px",
    background: "var(--gp-surface-muted)",
    color: "var(--gp-on-surface)",
    fontWeight: "var(--gp-customer-type-weight-600)",
    fontSize: "var(--gp-customer-type-size-13-5)",
    minHeight: "44px",
    padding: "0 16px",
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
  },
  videoPreview: {
    width: "100%",
    borderRadius: "14px",
    border: "1px solid var(--gp-outline)",
    background: "#0f172a",
    maxHeight: "260px",
    objectFit: "cover",
  },
  hiddenVideoPreview: {
    width: "1px",
    height: "1px",
    opacity: 0,
    position: "absolute",
    pointerEvents: "none",
  },
  inlineInputRow: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    gap: "10px",
  },
  textInput: {
    minHeight: "44px",
    borderRadius: "12px",
    border: "1px solid var(--gp-outline)",
    background: "var(--gp-surface-muted)",
    padding: "10px 14px",
    fontSize: "var(--gp-customer-type-size-14)",
    color: "var(--gp-on-surface)",
    outline: "none",
  },
  scanStatusText: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-13)",
    color: "var(--gp-muted-text)",
  },
  scanErrorText: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-13)",
    fontWeight: "var(--gp-customer-type-weight-600)",
    color: "var(--gp-danger, #dc2626)",
  },
  emptyResultCard: {
    borderRadius: "var(--gp-radius-card)",
    border: "1px dashed var(--gp-outline)",
    background: "var(--gp-surface)",
    padding: "32px 20px",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    textAlign: "center",
  },
  resultCard: {
    borderRadius: "var(--gp-radius-card)",
    border: "1px solid var(--gp-accent-ring, var(--gp-outline))",
    background: "var(--gp-surface)",
    padding: "20px",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
  },
  resultImage: {
    width: "100%",
    aspectRatio: "16 / 10",
    borderRadius: "12px",
    objectFit: "cover",
    background: "var(--gp-surface-muted)",
  },
  resultPlaceholderImage: {
    width: "100%",
    aspectRatio: "16 / 10",
    borderRadius: "12px",
    background: "var(--gp-surface-muted)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "var(--gp-muted-text)",
    fontSize: "var(--gp-customer-type-size-13)",
  },
  resultProductName: {
    margin: 0,
    fontSize: "var(--gp-customer-type-trace-product-name-size)",
    fontWeight: "var(--gp-customer-type-heading-weight)",
    color: "var(--gp-on-surface)",
  },
  resultInfoGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: "12px",
  },
  resultInfoItem: {
    display: "flex",
    flexDirection: "column",
    gap: "3px",
    padding: "10px 12px",
    borderRadius: "12px",
    background: "var(--gp-surface-muted)",
    border: "1px solid var(--gp-outline)",
  },
  resultInfoLabel: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-11)",
    fontWeight: "var(--gp-customer-type-label-weight)",
    color: "var(--gp-muted-text)",
    textTransform: "uppercase",
    letterSpacing: "0.4px",
  },
  resultInfoValue: {
    margin: 0,
    fontSize: "var(--gp-customer-type-size-13-5)",
    fontWeight: "var(--gp-customer-type-weight-600)",
    color: "var(--gp-on-surface)",
    lineHeight: "1.45",
  },
  resultFullWidth: {
    gridColumn: "1 / -1",
  },
  resultButtonGroup: {
    display: "flex",
    gap: "10px",
  },
  resultButton: {
    flex: 1,
    minHeight: "44px",
    borderRadius: "12px",
    border: "none",
    background: "var(--gp-primary)",
    color: "var(--gp-on-primary)",
    fontWeight: "var(--gp-customer-type-button-weight)",
    fontSize: "var(--gp-customer-type-size-14)",
    padding: "0 16px",
    cursor: "pointer",
    textDecoration: "none",
    textAlign: "center" as const,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
};

export default function ProfileScanBatchPage() {
  const [batchIdInput, setBatchIdInput] = useState("");
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<BatchOriginResult | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [cameraSupported, setCameraSupported] = useState(false);
  const [imageScanBusy, setImageScanBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<QrDetector | null>(null);

  const canUseBarcodeDetector = useMemo(() => {
    return typeof window !== "undefined" && "BarcodeDetector" in window;
  }, []);

  useEffect(() => {
    setCameraSupported(
      typeof navigator !== "undefined" &&
        !!navigator.mediaDevices?.getUserMedia,
    );
    if (!canUseBarcodeDetector || typeof window === "undefined") {
      return;
    }

    const BarcodeDetectorCtor = (
      window as unknown as Window & {
        BarcodeDetector: new (config: { formats: string[] }) => QrDetector;
      }
    ).BarcodeDetector;
    detectorRef.current = new BarcodeDetectorCtor({ formats: ["qr_code"] });
  }, [canUseBarcodeDetector]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const fetchBatchInfo = async (batchId: string): Promise<void> => {
    const normalized = batchId.trim();
    if (!normalized) {
      setScanError("Vui lòng nhập mã lô hàng.");
      return;
    }

    setScanStatus("Đang tra cứu lô hàng...");
    setScanError(null);
    setScanResult(null);

    try {
      const response = await fetch(
        `/api/traceability/batch/${encodeURIComponent(normalized)}`,
      );
      const data = (await response.json()) as
        BatchOriginResult | { error?: string };

      if (!response.ok) {
        const message =
          typeof data === "object" && data && "error" in data
            ? String(data.error ?? "")
            : "";
        throw new Error(message || "Không thể lấy thông tin batch.");
      }

      setScanResult(data as BatchOriginResult);
      setScanStatus("Đã tìm thấy thông tin batch.");
    } catch (requestError) {
      setScanStatus(null);
      setScanError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể lấy thông tin batch.",
      );
    }
  };

  const resolveQrText = async (rawQrText: string): Promise<void> => {
    const trimmed = rawQrText.trim();
    if (!trimmed) {
      setScanError("Không đọc được nội dung QR.");
      return;
    }

    setScanStatus("Đang giải mã QR...");
    setScanError(null);
    setScanResult(null);

    try {
      const response = await fetch("/api/traceability/scan", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ qrCode: trimmed }),
      });
      const data = (await response.json()) as
        BatchOriginResult | { error?: string };

      if (response.ok) {
        setScanResult(data as BatchOriginResult);
        setBatchIdInput((data as BatchOriginResult).batch_number);
        setScanStatus("Quét QR thành công.");
        return;
      }

      await fetchBatchInfo(trimmed);
    } catch (requestError) {
      setScanStatus(null);
      setScanError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể quét QR.",
      );
    }
  };

  const startCamera = async () => {
    if (!cameraSupported) {
      setScanError(
        "Không mở được camera. Hãy kiểm tra quyền truy cập camera hoặc chọn ảnh mã QR.",
      );
      return;
    }

    if (!videoRef.current) {
      setScanError("Khởi tạo camera thất bại. Thử tải lại trang.");
      return;
    }

    setScanError(null);
    setScanStatus("Đang mở camera...");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
        },
      });
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setCameraActive(true);
      setScanStatus("Camera đã sẵn sàng. Bấm 'Quét từ camera' để nhận diện.");
    } catch (requestError) {
      setScanStatus(null);
      if (requestError instanceof DOMException) {
        if (requestError.name === "NotAllowedError") {
          setScanError(
            "Bạn chưa cấp quyền camera. Hãy cho phép camera trong trình duyệt.",
          );
          return;
        }

        if (requestError.name === "NotFoundError") {
          setScanError("Không tìm thấy camera trên thiết bị.");
          return;
        }

        if (requestError.name === "NotReadableError") {
          setScanError(
            "Camera đang được sử dụng bởi ứng dụng khác. Hãy đóng ứng dụng đó và thử lại.",
          );
          return;
        }
      }

      setScanError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể truy cập camera.",
      );
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setCameraActive(false);
    setCameraBusy(false);
    setScanStatus("Đã tắt camera.");
  };

  const scanFromCamera = async () => {
    if (!videoRef.current) {
      setScanError("Không thể quét từ camera trên thiết bị này.");
      return;
    }

    setCameraBusy(true);
    setScanError(null);
    try {
      let qrText = "";

      if (detectorRef.current) {
        const codes = await detectorRef.current.detect(videoRef.current);
        qrText = codes[0]?.rawValue?.trim() ?? "";
      }

      if (!qrText) {
        const canvas = document.createElement("canvas");
        canvas.width = videoRef.current.videoWidth;
        canvas.height = videoRef.current.videoHeight;
        const context = canvas.getContext("2d", { willReadFrequently: true });

        if (!context) {
          throw new Error("Không thể đọc khung hình camera.");
        }

        context.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
        const imageData = context.getImageData(
          0,
          0,
          canvas.width,
          canvas.height,
        );
        qrText = decodeWithJsQr(imageData);
      }

      if (!qrText) {
        setScanStatus("Không tìm thấy QR. Thử đưa QR vào giữa khung hình.");
        return;
      }

      await resolveQrText(qrText);
    } catch (requestError) {
      setScanError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể quét từ camera.",
      );
    } finally {
      setCameraBusy(false);
    }
  };

  const scanFromImage = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";

    if (!file) {
      return;
    }

    setImageScanBusy(true);
    setScanError(null);
    setScanStatus("Đang đọc QR từ ảnh...");

    try {
      const bitmap = await createImageBitmap(file);
      let qrText = "";

      if (detectorRef.current) {
        const codes = await detectorRef.current.detect(bitmap);
        qrText = codes[0]?.rawValue?.trim() ?? "";
      }

      if (!qrText) {
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext("2d", { willReadFrequently: true });

        if (!context) {
          bitmap.close();
          throw new Error("Không thể đọc dữ liệu ảnh.");
        }

        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const imageData = context.getImageData(
          0,
          0,
          canvas.width,
          canvas.height,
        );
        qrText = decodeWithJsQr(imageData);
      }

      bitmap.close();

      if (!qrText) {
        setScanStatus(null);
        setScanError("Không tìm thấy mã QR trong ảnh vừa tải lên.");
        return;
      }

      await resolveQrText(qrText);
    } catch (requestError) {
      setScanStatus(null);
      setScanError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể đọc QR từ ảnh.",
      );
    } finally {
      setImageScanBusy(false);
    }
  };

  return (
    <div className={typography.page} style={styles.page}>
      <div style={styles.container}>
        <StorefrontPageHeader
          title="Truy xuất nguồn gốc"
          description="Quét mã QR hoặc nhập mã lô hàng để kiểm tra nguồn gốc sản phẩm."
          backHref="/profile"
          backLabel="Quay lại Hồ sơ"
        />

        <main style={styles.mainContent}>
          <section style={styles.scannerSection}>
            <h2 style={styles.sectionTitle}>Tra cứu lô hàng</h2>
            <p style={styles.sectionHint}>
              Quét bằng camera, tải ảnh QR, hoặc nhập mã lô hàng để xem thông
              tin lô hàng.
            </p>

            <div style={styles.inlineInputRow}>
              <input
                type="text"
                value={batchIdInput}
                onChange={(event) => setBatchIdInput(event.target.value)}
                placeholder="Nhập mã lô hàng"
                style={styles.textInput}
              />
              <button
                type="button"
                style={styles.scanButton}
                onClick={() => void fetchBatchInfo(batchIdInput)}
              >
                Tra cứu
              </button>
            </div>

            <div style={styles.scanControls}>
              {!cameraActive ? (
                <button
                  type="button"
                  style={styles.scanButton}
                  onClick={() => void startCamera()}
                >
                  Mở camera
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    style={styles.scanButton}
                    onClick={() => void scanFromCamera()}
                    disabled={cameraBusy}
                  >
                    {cameraBusy ? "Đang quét..." : "Quét từ camera"}
                  </button>
                  <button
                    type="button"
                    style={styles.scanButtonAlt}
                    onClick={stopCamera}
                  >
                    Tắt camera
                  </button>
                </>
              )}

              <label style={styles.scanButtonAlt}>
                {imageScanBusy ? "Đang xử lý ảnh..." : "Tải ảnh QR"}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(event) => void scanFromImage(event)}
                  style={{ display: "none" }}
                />
              </label>
            </div>

            <video
              ref={videoRef}
              muted
              playsInline
              style={
                cameraActive ? styles.videoPreview : styles.hiddenVideoPreview
              }
            />
            {scanStatus && <p style={styles.scanStatusText}>{scanStatus}</p>}
            {scanError && <p style={styles.scanErrorText}>{scanError}</p>}
          </section>

          {scanResult ? (
            <section style={styles.resultCard} aria-label="Kết quả truy xuất nguồn gốc">
              {scanResult.image_url ? (
                <img
                  src={scanResult.image_url}
                  alt={scanResult.product_name}
                  style={styles.resultImage}
                />
              ) : (
                <div style={styles.resultPlaceholderImage}>Chưa có hình ảnh</div>
              )}
              <h3 style={styles.resultProductName}>
                {scanResult.product_name}
              </h3>
              <div style={styles.resultInfoGrid}>
                <div style={styles.resultInfoItem}>
                  <span style={styles.resultInfoLabel}>Lô hàng</span>
                  <span style={styles.resultInfoValue}>
                    {scanResult.batch_number}
                  </span>
                </div>
                <div style={styles.resultInfoItem}>
                  <span style={styles.resultInfoLabel}>Nhà cung cấp</span>
                  <span style={styles.resultInfoValue}>
                    {scanResult.supplier_name ?? "Đang cập nhật"}
                  </span>
                </div>
                <div style={styles.resultInfoItem}>
                  <span style={styles.resultInfoLabel}>Nơi sản xuất</span>
                  <span style={styles.resultInfoValue}>
                    {scanResult.production_location ?? "Đang cập nhật"}
                  </span>
                </div>
                <div style={styles.resultInfoItem}>
                  <span style={styles.resultInfoLabel}>Thu hoạch</span>
                  <span style={styles.resultInfoValue}>
                    {scanResult.harvest_date}
                  </span>
                </div>
                <div style={styles.resultInfoItem}>
                  <span style={styles.resultInfoLabel}>Hạn sử dụng</span>
                  <span style={styles.resultInfoValue}>
                    {scanResult.expire_date}
                  </span>
                </div>
                <div style={styles.resultInfoItem}>
                  <span style={styles.resultInfoLabel}>Chứng nhận</span>
                  <span style={styles.resultInfoValue}>
                    {scanResult.certification ?? "Không có"}
                  </span>
                </div>
              </div>
              <div style={styles.resultButtonGroup}>
                <Link
                  href={`/product-detail/${scanResult.product_id}`}
                  style={styles.resultButton}
                >
                  Xem sản phẩm
                </Link>
              </div>
            </section>
          ) : (
            <section style={styles.emptyResultCard}>
              <h3 style={styles.sectionTitle}>Thông tin nguồn gốc sản phẩm</h3>
              <p style={styles.sectionHint}>
                Nhập mã lô hàng, mở camera quét trực tiếp hoặc tải ảnh mã QR trên bao bì để xem nhà cung cấp, ngày thu hoạch và hạn sử dụng.
              </p>
            </section>
          )}
        </main>

        <NavigationBar />
      </div>
    </div>
  );
}
