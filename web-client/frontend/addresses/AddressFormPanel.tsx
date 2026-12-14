"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  LocateFixed,
  MapPin,
  RotateCcw,
  Search,
} from "lucide-react";
import {
  fetchVnAdminUnits,
  parseSavedAddressToParts,
  type AddressPrecision,
  type LocationCandidate,
  type SavedAddress,
  type VnProvinceOption,
} from "./address-types";
import type { MapPinPoint } from "./MiniAddressMap";
import SearchableSelect from "./SearchableSelect";
import { useCustomerAddresses } from "./useCustomerAddresses";
import styles from "./AddressFormPanel.module.css";

const MiniAddressMap = dynamic(() => import("./MiniAddressMap"), {
  ssr: false,
  loading: () => (
    <div className={styles.mapLoading}>Đang tải bản đồ khu vực...</div>
  ),
});

const LABEL_PRESETS = ["Nhà riêng", "Công ty", "KTX / Trọ"] as const;

type AddressFormPanelProps = {
  initialAddress?: SavedAddress | null;
  defaultToPrimary?: boolean;
  submitLabel?: string;
  cancelLabel?: string;
  onCancel?: () => void;
  onSaved: (saved: SavedAddress) => void | Promise<void>;
};

export default function AddressFormPanel({
  initialAddress = null,
  defaultToPrimary = false,
  submitLabel = "Lưu địa chỉ",
  cancelLabel = "Hủy",
  onCancel,
  onSaved,
}: AddressFormPanelProps) {
  const { publishSavedAddress } = useCustomerAddresses();
  const initialLabel = initialAddress?.label?.trim() || "Nhà riêng";
  const initialIsPreset = (LABEL_PRESETS as readonly string[]).includes(
    initialLabel,
  );

  const [provinces, setProvinces] = useState<VnProvinceOption[]>([]);
  const [unitsLoading, setUnitsLoading] = useState(true);
  const [unitsError, setUnitsError] = useState("");

  const [labelMode, setLabelMode] = useState<string>(
    initialIsPreset ? initialLabel : "__custom__",
  );
  const [customLabel, setCustomLabel] = useState(
    initialIsPreset ? "" : initialLabel,
  );
  const [provinceName, setProvinceName] = useState("");
  const [wardName, setWardName] = useState("");
  const [detail, setDetail] = useState(initialAddress?.address ?? "");
  const [isDefault, setIsDefault] = useState(
    initialAddress ? initialAddress.is_default : defaultToPrimary,
  );

  const [candidates, setCandidates] = useState<LocationCandidate[]>([]);
  const [activeAnchor, setActiveAnchor] = useState<LocationCandidate | null>(
    initialAddress
      ? {
          address: initialAddress.address,
          displayLabel: initialAddress.address,
          latitude: initialAddress.latitude,
          longitude: initialAddress.longitude,
          precision: "exact",
          maxPinRadiusKm: 15,
        }
      : null,
  );
  const [pin, setPin] = useState<MapPinPoint | null>(
    initialAddress
      ? {
          latitude: initialAddress.latitude,
          longitude: initialAddress.longitude,
        }
      : null,
  );
  const [pinMovedManually, setPinMovedManually] = useState(false);

  const [locating, setLocating] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetchVnAdminUnits()
      .then((list) => {
        if (!active) return;
        setProvinces(list);
        if (initialAddress?.address) {
          const parsed = parseSavedAddressToParts(initialAddress.address, list);
          setProvinceName(parsed.provinceName);
          setWardName(parsed.wardName);
          setDetail(parsed.detail || initialAddress.address);
        }
      })
      .catch((err) => {
        if (!active) return;
        setUnitsError(
          err instanceof Error
            ? err.message
            : "Không tải được danh mục Tỉnh/Xã.",
        );
      })
      .finally(() => {
        if (active) setUnitsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialAddress?.address]);

  const provinceOptions = useMemo(
    () => provinces.map((p) => ({ value: p.name, label: p.name })),
    [provinces],
  );

  const selectedProvince = useMemo(
    () => provinces.find((p) => p.name === provinceName) ?? null,
    [provinces, provinceName],
  );

  const wardOptions = useMemo(
    () =>
      (selectedProvince?.wards ?? []).map((w) => ({
        value: w.name,
        label: w.name,
      })),
    [selectedProvince],
  );

  const effectiveLabel =
    labelMode === "__custom__" ? customLabel.trim() : labelMode;

  const fullAddress = useMemo(() => {
    const cleanDetail = detail.trim().replace(/[,\s]+$/g, "");
    const parts = [cleanDetail, wardName.trim(), provinceName.trim()].filter(
      Boolean,
    );
    return parts.join(", ");
  }, [detail, wardName, provinceName]);

  const canLocate = Boolean(
    detail.trim().length >= 3 && provinceName.trim() && wardName.trim(),
  );

  function invalidateLocation() {
    setCandidates([]);
    setActiveAnchor(null);
    setPin(null);
    setPinMovedManually(false);
    setError("");
  }

  async function locateAddress(): Promise<{
    anchor: LocationCandidate;
    point: MapPinPoint;
  } | null> {
    if (!provinceName.trim() || !wardName.trim()) {
      setError("Vui lòng chọn đầy đủ Tỉnh/Thành phố và Phường/Xã.");
      return null;
    }
    if (detail.trim().length < 3) {
      setError(
        "Vui lòng nhập địa chỉ chi tiết (số nhà, đường, KTX, ấp/thôn hoặc mốc dễ tìm).",
      );
      return null;
    }

    setLocating(true);
    setError("");
    try {
      const url = new URL("/api/location", window.location.origin);
      url.searchParams.set("q", fullAddress);
      url.searchParams.set("province", provinceName);
      url.searchParams.set("ward", wardName);

      const response = await fetch(url.toString(), { cache: "no-store" });
      const data = (await response.json()) as {
        items?: LocationCandidate[];
        error?: string;
      };
      if (!response.ok || !data.items?.length) {
        throw new Error(
          data.error || "Không định vị được khu vực này. Hãy kiểm tra lại địa chỉ.",
        );
      }

      const first = data.items[0];
      const nextPin = {
        latitude: first.latitude,
        longitude: first.longitude,
      };
      setCandidates(data.items);
      setActiveAnchor(first);
      setPin(nextPin);
      setPinMovedManually(false);
      return { anchor: first, point: nextPin };
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể định vị địa chỉ.",
      );
      return null;
    } finally {
      setLocating(false);
    }
  }

  function handleUseCurrentGps() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("Trình duyệt không hỗ trợ lấy vị trí GPS.");
      return;
    }
    setGpsBusy(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setPin({
          latitude: Number(position.coords.latitude.toFixed(6)),
          longitude: Number(position.coords.longitude.toFixed(6)),
        });
        setPinMovedManually(true);
        setGpsBusy(false);
      },
      (geoErr) => {
        setError(
          geoErr.code === 1
            ? "Bạn chưa cấp quyền vị trí GPS cho trình duyệt. Bạn vẫn có thể kéo ghim trực tiếp trên bản đồ."
            : "Không lấy được tín hiệu GPS hiện tại. Bạn có thể kéo ghim trực tiếp trên bản đồ.",
        );
        setGpsBusy(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 },
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving || locating) return;

    if (!effectiveLabel) {
      setError("Vui lòng chọn hoặc nhập tên gợi nhớ (VD: Nhà riêng, Công ty).");
      return;
    }
    if (fullAddress.length < 12 || fullAddress.length > 255) {
      setError(
        "Địa chỉ đầy đủ cần từ 12 đến 255 ký tự (gồm địa chỉ chi tiết, Phường/Xã và Tỉnh/Thành phố).",
      );
      return;
    }

    let currentPin = pin;
    if (!currentPin) {
      const located = await locateAddress();
      if (!located) return;
      currentPin = located.point;
    }

    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/account/addresses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: initialAddress?.id ?? null,
          label: effectiveLabel,
          address: fullAddress,
          province: provinceName || undefined,
          ward: wardName || undefined,
          latitude: currentPin.latitude,
          longitude: currentPin.longitude,
          isDefault,
        }),
      });
      const data = (await response.json()) as SavedAddress & { error?: string };
      if (!response.ok || !data.id) {
        throw new Error(data.error || "Không lưu được địa chỉ giao hàng.");
      }
      await publishSavedAddress(data);
      await onSaved(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không lưu được địa chỉ giao hàng.",
      );
    } finally {
      setSaving(false);
    }
  }

  const precision: AddressPrecision = activeAnchor?.precision ?? "exact";

  return (
    <form className={styles.form} onSubmit={(e) => void handleSubmit(e)}>
      {error || unitsError ? (
        <div role="alert" className={styles.errorBox}>
          <AlertCircle size={16} aria-hidden="true" />
          <span>{error || unitsError}</span>
        </div>
      ) : null}

      {/* 1. Nhãn địa chỉ chọn nhanh */}
      <div className={styles.section}>
        <span className={styles.sectionLabel}>Tên gợi nhớ</span>
        <div className={styles.chipRow}>
          {LABEL_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`${styles.chip} ${
                labelMode === preset ? styles.chipActive : ""
              }`}
              onClick={() => setLabelMode(preset)}
            >
              {preset}
            </button>
          ))}
          <button
            type="button"
            className={`${styles.chip} ${
              labelMode === "__custom__" ? styles.chipActive : ""
            }`}
            onClick={() => setLabelMode("__custom__")}
          >
            Khác...
          </button>
        </div>

        {labelMode === "__custom__" ? (
          <input
            type="text"
            maxLength={80}
            value={customLabel}
            onChange={(e) => setCustomLabel(e.target.value)}
            placeholder="Ví dụ: Nhà ngoại, Quán cà phê, Cổng sau..."
            className={styles.input}
            required
          />
        ) : null}
      </div>

      {/* 2. Hành chính 2 cấp mới 2025 (Searchable Combobox) */}
      <div className={styles.twoCol}>
        <SearchableSelect
          label="Tỉnh / Thành phố"
          placeholder={
            unitsLoading
              ? "Đang tải danh sách..."
              : "Gõ có dấu hoặc không dấu..."
          }
          options={provinceOptions}
          value={provinceName}
          disabled={unitsLoading}
          required
          onChange={(nextProv) => {
            setProvinceName(nextProv);
            setWardName("");
            invalidateLocation();
          }}
        />

        <SearchableSelect
          label="Phường / Xã"
          placeholder={
            provinceName
              ? "Gõ tên Phường/Xã để lọc..."
              : "Chọn Tỉnh/TP trước"
          }
          options={wardOptions}
          value={wardName}
          disabled={!provinceName || unitsLoading}
          emptyText="Không thấy Phường/Xã này trong tỉnh đã chọn."
          required
          onChange={(nextWard) => {
            setWardName(nextWard);
            invalidateLocation();
          }}
        />
      </div>

      {/* 3. Địa chỉ chi tiết linh hoạt */}
      <div className={styles.section}>
        <label htmlFor="gp-address-detail" className={styles.sectionLabel}>
          Địa chỉ chi tiết (số nhà, đường, KTX, ấp/thôn hoặc mốc dễ tìm)
          <span className={styles.requiredMark}>*</span>
        </label>
        <input
          id="gp-address-detail"
          type="text"
          maxLength={170}
          value={detail}
          onChange={(e) => {
            setDetail(e.target.value);
            invalidateLocation();
          }}
          placeholder="VD: Ký túc xá Cỏ May, khu phố 33 — hoặc Đối diện tiệm cắt tóc Hạ Mây, ấp Thừa Trung"
          className={styles.input}
          required
        />

        {fullAddress ? (
          <div className={styles.previewBox}>
            <MapPin size={14} aria-hidden="true" />
            <span>
              <strong>Shipper sẽ thấy:</strong> {fullAddress}
            </span>
          </div>
        ) : null}
      </div>

      {/* 4. Định vị & Bản đồ mini kéo ghim + GPS */}
      <div className={styles.mapSection}>
        <div className={styles.mapSectionHeader}>
          <div>
            <span className={styles.sectionLabel}>
              Vị trí giao hàng trên bản đồ
            </span>
            <p className={styles.hint}>
              Giúp tính đúng phí ship và dẫn đường chính xác cho shipper.
            </p>
          </div>
          <button
            type="button"
            className={styles.locateBtn}
            disabled={!canLocate || locating || saving}
            onClick={() => void locateAddress()}
          >
            <Search size={15} aria-hidden="true" />
            <span>
              {locating
                ? "Đang định vị..."
                : pin
                  ? "Định vị lại"
                  : "Định vị vị trí"}
            </span>
          </button>
        </div>

        {pin && activeAnchor ? (
          <div className={styles.mapCard}>
            <div className={styles.mapToolbar}>
              <span
                className={`${styles.precisionBadge} ${
                  precision === "ward" && !pinMovedManually
                    ? styles.precisionWarn
                    : styles.precisionOk
                }`}
              >
                <CheckCircle2 size={14} aria-hidden="true" />
                <span>
                  {pinMovedManually
                    ? "Đã tinh chỉnh ghim theo vị trí bạn chọn"
                    : precision === "ward"
                      ? "Định vị khu vực Phường/Xã — bạn có thể kéo ghim sát nhà hơn"
                      : "Đã định vị chính xác trên bản đồ"}
                </span>
              </span>

              <div className={styles.mapToolBtns}>
                <button
                  type="button"
                  className={styles.toolBtn}
                  disabled={gpsBusy || saving}
                  onClick={handleUseCurrentGps}
                >
                  <LocateFixed size={14} aria-hidden="true" />
                  <span>{gpsBusy ? "Đang lấy GPS..." : "Vị trí hiện tại"}</span>
                </button>

                {pinMovedManually ? (
                  <button
                    type="button"
                    className={styles.toolBtn}
                    onClick={() => {
                      setPin({
                        latitude: activeAnchor.latitude,
                        longitude: activeAnchor.longitude,
                      });
                      setPinMovedManually(false);
                      setError("");
                    }}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>Về gợi ý</span>
                  </button>
                ) : null}
              </div>
            </div>

            <MiniAddressMap
              pin={pin}
              anchor={{
                latitude: activeAnchor.latitude,
                longitude: activeAnchor.longitude,
              }}
              maxRadiusKm={activeAnchor.maxPinRadiusKm ?? 15}
              onPinChange={(nextPoint) => {
                setPin(nextPoint);
                setPinMovedManually(true);
                setError("");
              }}
            />

            <p className={styles.mapTip}>
              Mẹo: Chạm lên bản đồ hoặc kéo ghim xanh về đúng cổng nhà / ngã ba
              gần bạn nhất.
            </p>

            {candidates.length > 1 ? (
              <div className={styles.candidateList}>
                <span className={styles.candidateHeading}>
                  Gợi ý vị trí khác trong khu vực:
                </span>
                <div className={styles.candidateChips}>
                  {candidates.slice(0, 3).map((cand, idx) => {
                    const isPicked =
                      activeAnchor.latitude === cand.latitude &&
                      activeAnchor.longitude === cand.longitude;
                    return (
                      <button
                        key={`${cand.latitude}-${cand.longitude}-${idx}`}
                        type="button"
                        className={`${styles.candidateChip} ${
                          isPicked ? styles.candidateChipActive : ""
                        }`}
                        onClick={() => {
                          setActiveAnchor(cand);
                          setPin({
                            latitude: cand.latitude,
                            longitude: cand.longitude,
                          });
                          setPinMovedManually(false);
                          setError("");
                        }}
                      >
                        {cand.displayLabel || cand.address}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className={styles.mapPlaceholder}>
            <MapPin size={18} aria-hidden="true" />
            <span>
              Chọn Tỉnh/TP, Phường/Xã và nhập địa chỉ chi tiết, sau đó bấm{" "}
              <strong>Định vị vị trí</strong> để kiểm tra ghim trên bản đồ.
            </span>
          </div>
        )}
      </div>

      {/* 5. Mặc định & Nút hành động */}
      <label className={styles.checkboxRow}>
        <input
          type="checkbox"
          checked={isDefault}
          onChange={(e) => setIsDefault(e.target.checked)}
        />
        <span>Đặt làm địa chỉ giao hàng mặc định</span>
      </label>

      <div className={styles.actions}>
        {onCancel ? (
          <button
            type="button"
            className={styles.cancelBtn}
            disabled={saving}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
        ) : null}
        <button
          type="submit"
          className={styles.submitBtn}
          disabled={saving || locating || !canLocate}
        >
          {saving ? "Đang lưu..." : locating ? "Đang định vị..." : submitLabel}
        </button>
      </div>
    </form>
  );
}
