"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  MapPin,
  Pencil,
  Plus,
  Star,
  Trash2,
} from "lucide-react";
import AddressFormPanel from "../../addresses/AddressFormPanel";
import type { SavedAddress } from "../../addresses/address-types";
import NavigationBar from "../../dashboard/components/NavigationBar";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import styles from "./AddressBook.module.css";

export default function AddressBook() {
  const [items, setItems] = useState<SavedAddress[]>([]);
  const [editing, setEditing] = useState(false);
  const [editingItem, setEditingItem] = useState<SavedAddress | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const r = await fetch("/api/account/addresses", {
        cache: "no-store",
        signal,
      });
      const d = (await r.json()) as { items?: SavedAddress[]; error?: string };
      if (!r.ok) throw new Error(d.error || "Không tải được sổ địa chỉ.");
      if (!signal?.aborted) setItems(d.items ?? []);
    } catch (e) {
      if (!signal?.aborted) {
        setError(e instanceof Error ? e.message : "Không tải được sổ địa chỉ.");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/account/addresses", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => {
        const d = (await r.json()) as { items?: SavedAddress[]; error?: string };
        if (!r.ok) throw new Error(d.error || "Không tải được sổ địa chỉ.");
        return d.items ?? [];
      })
      .then((list) => {
        if (!controller.signal.aborted) setItems(list);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(
            e instanceof Error ? e.message : "Không tải được sổ địa chỉ.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  function openForm(item?: SavedAddress) {
    setEditing(true);
    setEditingItem(item ?? null);
    setNotice("");
    setError("");
  }

  async function setAsDefault(item: SavedAddress) {
    if (busyId || item.is_default) return;
    setBusyId(item.id);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/account/addresses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(d.error || "Không đặt được địa chỉ mặc định.");
      setNotice(`Đã đặt "${item.label}" làm địa chỉ mặc định.`);
      await load();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Không đặt được địa chỉ mặc định.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function remove(item: SavedAddress) {
    if (busyId || !window.confirm(`Xóa địa chỉ "${item.label}"?`)) return;
    setBusyId(item.id);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/account/addresses", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(d.error || "Không xóa được địa chỉ.");
      if (editingItem?.id === item.id) {
        setEditing(false);
        setEditingItem(null);
      }
      setNotice("Đã xóa địa chỉ khỏi sổ.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không xóa được địa chỉ.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <StorefrontPageHeader
          title="Sổ địa chỉ giao hàng"
          description="Lưu tối đa 20 địa chỉ theo danh mục 2 cấp mới 2025, kèm ghim bản đồ chính xác cho shipper."
          backHref="/profile"
          backLabel="Quay lại Hồ sơ"
          action={
            !loading && items.length > 0 && !(editing && !editingItem) ? (
              <button
                type="button"
                className={styles.addBtn}
                disabled={Boolean(busyId) || items.length >= 20}
                onClick={() => openForm()}
              >
                <Plus size={16} aria-hidden="true" />
                <span>Thêm địa chỉ</span>
              </button>
            ) : undefined
          }
        />

        <main className={styles.main}>
          {error ? (
            <div role="alert" className={`${styles.alert} ${styles.alertError}`}>
              <AlertCircle size={17} aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          {notice ? (
            <div
              role="status"
              className={`${styles.alert} ${styles.alertSuccess}`}
            >
              <CheckCircle2 size={17} aria-hidden="true" />
              <span>{notice}</span>
            </div>
          ) : null}

          <div
            className={`${styles.splitLayout} ${
              editing ? styles.splitLayoutEditing : ""
            }`}
          >
            <div>
              {loading ? (
                <div className={styles.emptyCard} role="status">
                  <p className={styles.emptyDesc}>Đang tải sổ địa chỉ...</p>
                </div>
              ) : items.length > 0 ? (
                <div className={styles.addressGrid}>
                  {items.map((item) => {
                    const isBusy = busyId === item.id;
                    return (
                      <article
                        key={item.id}
                        className={`${styles.card} ${
                          item.is_default ? styles.cardDefault : ""
                        }`}
                      >
                        <div className={styles.cardTop}>
                          <div className={styles.labelGroup}>
                            <span
                              className={styles.pinIcon}
                              aria-hidden="true"
                            >
                              <MapPin size={17} />
                            </span>
                            <h2 className={styles.addressLabel}>
                              {item.label}
                            </h2>
                          </div>
                          {item.is_default ? (
                            <span className={styles.defaultBadge}>
                              Mặc định
                            </span>
                          ) : null}
                        </div>

                        <p className={styles.addressText}>{item.address}</p>

                        <div className={styles.cardActions}>
                          {!item.is_default ? (
                            <button
                              type="button"
                              className={styles.actionBtn}
                              disabled={Boolean(busyId)}
                              onClick={() => void setAsDefault(item)}
                            >
                              <Star size={14} aria-hidden="true" />
                              <span>
                                {isBusy ? "Đang cập nhật..." : "Đặt mặc định"}
                              </span>
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className={styles.actionBtn}
                            disabled={Boolean(busyId)}
                            onClick={() => openForm(item)}
                          >
                            <Pencil size={14} aria-hidden="true" />
                            <span>Chỉnh sửa</span>
                          </button>
                          <button
                            type="button"
                            className={`${styles.actionBtn} ${styles.actionBtnDanger}`}
                            disabled={Boolean(busyId)}
                            onClick={() => void remove(item)}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            <span>Xóa</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className={styles.emptyCard}>
                  <span className={styles.pinIcon} aria-hidden="true">
                    <MapPin size={22} />
                  </span>
                  <h2 className={styles.emptyTitle}>
                    Chưa có địa chỉ giao hàng nào
                  </h2>
                  <p className={styles.emptyDesc}>
                    Thêm địa chỉ nhà riêng, công ty hoặc ký túc xá để đặt hàng
                    nhanh hơn và tính phí giao hàng chuẩn xác.
                  </p>
                  <button
                    type="button"
                    className={styles.addBtn}
                    onClick={() => openForm()}
                  >
                    <Plus size={16} aria-hidden="true" />
                    <span>Thêm địa chỉ giao hàng</span>
                  </button>
                </div>
              )}
            </div>

            {editing ? (
              <section
                className={styles.formCard}
                aria-label={
                  editingItem ? "Chỉnh sửa địa chỉ" : "Thêm địa chỉ mới"
                }
              >
                <h2 className={styles.formTitle}>
                  {editingItem ? "Chỉnh sửa địa chỉ" : "Thêm địa chỉ mới"}
                </h2>

                <AddressFormPanel
                  key={editingItem?.id ?? "new-address-book"}
                  initialAddress={editingItem}
                  defaultToPrimary={items.length === 0}
                  submitLabel={
                    editingItem ? "Lưu thay đổi" : "Lưu vào sổ địa chỉ"
                  }
                  cancelLabel="Hủy"
                  onCancel={() => {
                    setEditing(false);
                    setEditingItem(null);
                  }}
                  onSaved={async () => {
                    setEditing(false);
                    setEditingItem(null);
                    setNotice(
                      editingItem
                        ? "Đã cập nhật địa chỉ giao hàng."
                        : "Đã thêm địa chỉ mới vào sổ.",
                    );
                    await load();
                  }}
                />
              </section>
            ) : null}
          </div>
        </main>

        <NavigationBar />
      </div>
    </div>
  );
}
