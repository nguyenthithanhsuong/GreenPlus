"use client";

import { useEffect, useState } from "react";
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
import { acquireBodyScrollLock } from "../shared/body-scroll-lock";
import styles from "./AddressPickerModal.module.css";

type AddressPickerModalProps = {
  open: boolean;
  addresses: SavedAddress[];
  selectedAddressId: string;
  initialMode?: "list" | "create";
  onClose: () => void;
  onSelect: (address: SavedAddress) => void;
  onAddressesChanged: (nextAddresses: SavedAddress[], chosen: SavedAddress) => void;
};

export default function AddressPickerModal(props: AddressPickerModalProps) {
  if (!props.open) return null;
  return <AddressPickerModalContent {...props} />;
}

function AddressPickerModalContent({
  addresses,
  selectedAddressId,
  initialMode = "list",
  onClose,
  onSelect,
  onAddressesChanged,
}: AddressPickerModalProps) {
  const [mode, setMode] = useState<"list" | "form">(
    initialMode === "create" || addresses.length === 0 ? "form" : "list",
  );
  const [editingItem, setEditingItem] = useState<SavedAddress | null>(null);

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

  async function handleSaved(saved: SavedAddress) {
    let nextList = addresses;
    try {
      const res = await fetch("/api/account/addresses", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { items?: SavedAddress[] };
        if (Array.isArray(data.items)) {
          nextList = data.items;
        }
      }
    } catch {
      // Fallback to optimistic merge if refresh fails transiently
      const without = addresses.filter((item) => item.id !== saved.id);
      nextList = [
        saved,
        ...without.map((item) =>
          saved.is_default ? { ...item, is_default: false } : item,
        ),
      ];
    }
    onAddressesChanged(nextList, saved);
    onClose();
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
                      <button
                        type="button"
                        className={styles.addressSelectArea}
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

                      <button
                        type="button"
                        className={styles.editIconBtn}
                        aria-label={`Chỉnh sửa ${addr.label}`}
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

              {addresses.length < 20 ? (
                <button
                  type="button"
                  className={styles.addNewBtn}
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
