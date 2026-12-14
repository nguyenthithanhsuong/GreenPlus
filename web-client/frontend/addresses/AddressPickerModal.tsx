"use client";

import { useEffect, useState } from "react";
import { useAuthStore } from "@/lib/stores/authStore";
import {
  ArrowLeft,
  Check,
  MapPin,
  Pencil,
  Plus,
  X,
} from "lucide-react";
import type { SavedAddress } from "./address-types";
import AddressFormPanel from "./AddressFormPanel";
import { useCustomerAddresses } from "./useCustomerAddresses";
import { acquireBodyScrollLock } from "../shared/body-scroll-lock";
import styles from "./AddressPickerModal.module.css";
import CustomerReadFeedback from "../shared/components/CustomerReadFeedback";

type AddressPickerModalProps = {
  open: boolean;
  addresses: SavedAddress[];
  selectedAddressId: string;
  initialMode?: "list" | "create";
  onClose: () => void;
  onSelect: (address: SavedAddress) => void;
  onSaved?: (address: SavedAddress) => void;
};

export default function AddressPickerModal(props: AddressPickerModalProps) {
  const sessionId = useAuthStore((state) => state.session?.session_id ?? "");
  if (!props.open) return null;
  return <AddressPickerModalContent key={sessionId} {...props} />;
}

function AddressPickerModalContent({
  addresses,
  selectedAddressId,
  initialMode = "list",
  onClose,
  onSelect,
  onSaved,
}: AddressPickerModalProps) {
  const { publishSavedAddress, error: loadError, fetching, refetch } = useCustomerAddresses();
  const [mode, setMode] = useState<"list" | "form">(
    initialMode === "create" || addresses.length === 0 ? "form" : "list",
  );
  const [editingItem, setEditingItem] = useState<SavedAddress | null>(null);
  const [defaultSavingId, setDefaultSavingId] = useState<string | null>(null);
  const [defaultError, setDefaultError] = useState("");

  useEffect(() => {
    return acquireBodyScrollLock();
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  function handleSaved(saved: SavedAddress) {
    // AddressFormPanel has already published the server-confirmed row.
    onSelect(saved);
    onSaved?.(saved);
    onClose();
  }

  async function handleSetDefault(address: SavedAddress) {
    if (defaultSavingId || address.is_default) return;
    setDefaultSavingId(address.id);
    setDefaultError("");
    try {
      const response = await fetch("/api/account/addresses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: address.id }),
      });
      const saved = (await response.json()) as SavedAddress & { error?: string };
      if (!response.ok || !saved.id) {
        throw new Error(saved.error || "Không đặt được địa chỉ mặc định.");
      }
      await publishSavedAddress(saved);
      // Use the confirmed default for this order through the normal selection flow.
      handleSaved(saved);
    } catch (error) {
      setDefaultError(error instanceof Error ? error.message : "Không đặt được địa chỉ mặc định.");
    } finally {
      setDefaultSavingId(null);
    }
  }

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label="Chọn địa chỉ giao hàng"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.modal}>
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            {mode === "form" && addresses.length > 0 ? (
              <button
                type="button"
                className={styles.backBtn}
                aria-label="Quay lại danh sách địa chỉ"
                onClick={() => {
                  setMode("list");
                  setEditingItem(null);
                }}
              >
                <ArrowLeft size={18} aria-hidden="true" />
              </button>
            ) : (
              <span className={styles.headerIcon} aria-hidden="true">
                <MapPin size={18} />
              </span>
            )}
            <div>
              <h2 className={styles.title}>
                {mode === "list"
                  ? "Chọn địa chỉ giao hàng"
                  : editingItem
                    ? "Chỉnh sửa địa chỉ"
                    : "Thêm địa chỉ giao hàng mới"}
              </h2>
              <p className={styles.subtitle}>
                {mode === "list"
                  ? "Địa chỉ được đồng bộ trực tiếp với Sổ địa chỉ của bạn."
                  : "Địa chỉ mới sẽ được lưu vào Sổ địa chỉ và áp dụng ngay cho đơn này."}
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
        </div>

        <div className={styles.body}>
          {loadError ? <CustomerReadFeedback error message="Chưa cập nhật được sổ địa chỉ." pending={fetching} onRetry={() => void refetch()} /> : null}
          {mode === "list" ? (
            <div className={styles.listWrap}>
              <div className={styles.addressList}>
                {addresses.map((addr) => {
                  const isSelected = addr.id === selectedAddressId;
                  return (
                    <div
                      key={addr.id}
                      className={`${styles.addressCard} ${
                        isSelected ? styles.addressCardSelected : ""
                      }`}
                    >
                      <div className={styles.addressMain}>
                        <button
                          type="button"
                          className={styles.addressSelectArea}
                          disabled={Boolean(defaultSavingId)}
                          onClick={() => {
                            onSelect(addr);
                            onClose();
                          }}
                        >
                          <span
                            className={`${styles.radioDot} ${
                              isSelected ? styles.radioDotActive : ""
                            }`}
                            aria-hidden="true"
                          >
                            {isSelected ? <Check size={12} /> : null}
                          </span>
                          <span className={styles.addressInfo}>
                            <span className={styles.addressTopRow}>
                              <strong className={styles.addressLabel}>
                                {addr.label}
                              </strong>
                              {addr.is_default ? (
                                <span className={styles.defaultPill}>
                                  Mặc định
                                </span>
                              ) : null}
                            </span>
                            <span className={styles.addressText}>
                              {addr.address}
                            </span>
                          </span>
                        </button>
                        {!addr.is_default ? (
                          <button
                            type="button"
                            className={styles.defaultAction}
                            aria-label={`Đặt ${addr.label} làm địa chỉ mặc định`}
                            aria-busy={defaultSavingId === addr.id}
                            disabled={Boolean(defaultSavingId)}
                            onClick={() => void handleSetDefault(addr)}
                          >
                            {defaultSavingId === addr.id ? "Đang lưu..." : "Đặt làm mặc định"}
                          </button>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        className={styles.editIconBtn}
                        aria-label={`Chỉnh sửa ${addr.label}`}
                        disabled={Boolean(defaultSavingId)}
                        onClick={() => {
                          setEditingItem(addr);
                          setMode("form");
                        }}
                      >
                        <Pencil size={15} aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {defaultError ? (
                <p className={`${styles.defaultFeedback} ${styles.defaultError}`} role="alert">
                  {defaultError}
                </p>
              ) : null}

              {addresses.length < 20 ? (
                <button
                  type="button"
                  className={styles.addNewBtn}
                  disabled={Boolean(defaultSavingId)}
                  onClick={() => {
                    setEditingItem(null);
                    setMode("form");
                  }}
                >
                  <Plus size={16} aria-hidden="true" />
                  <span>Thêm địa chỉ giao hàng mới</span>
                </button>
              ) : null}
            </div>
          ) : (
            <AddressFormPanel
              key={editingItem?.id ?? "new-address"}
              initialAddress={editingItem}
              defaultToPrimary={addresses.length === 0}
              submitLabel={
                editingItem
                  ? "Cập nhật & chọn địa chỉ này"
                  : "Lưu & giao đến địa chỉ này"
              }
              cancelLabel={addresses.length > 0 ? "Quay lại" : "Đóng"}
              onCancel={() => {
                if (addresses.length > 0) {
                  setMode("list");
                  setEditingItem(null);
                } else {
                  onClose();
                }
              }}
              onSaved={handleSaved}
            />
          )}
        </div>
      </div>
    </div>
  );
}
