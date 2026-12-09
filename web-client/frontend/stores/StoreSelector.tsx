"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  LocateFixed,
  MapPin,
  Store as StoreIcon,
  X,
  Search,
} from "lucide-react";
import {
  type ActiveStore,
  nearestStore,
  selectStore,
  clearSelectedStore,
  selectedStoreId,
} from "@/lib/stores/store-selection";
import { useAuthStore } from "@/lib/stores/authStore";
import { useSelectedStoreId } from "@/lib/stores/use-selected-store";
import CustomerReadFeedback from "../shared/components/CustomerReadFeedback";

const EMPTY_STORES: ActiveStore[] = [];

export default function StoreSelector() {
  const authUser = useAuthStore((state) =>
    state.isAuthenticated ? state.user : null,
  );
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);
  const id = useSelectedStoreId();
  const storeQuery = useQuery({
    queryKey: ["customer-active-stores"],
    queryFn: async ({ signal }): Promise<ActiveStore[]> => {
      const response = await fetch("/api/stores", { cache: "no-store", signal });
      if (!response.ok) throw new Error("Không tải được cửa hàng");
      const data = (await response.json()) as { items?: ActiveStore[] };
      if (!Array.isArray(data.items)) throw new Error("Không tải được cửa hàng");
      return data.items;
    },
    // Preserve the displayed store across navigation, while still checking
    // the current active list whenever a picker mounts.
    staleTime: 0,
    gcTime: 30 * 60_000,
    refetchOnMount: "always",
    retry: false,
  });
  const stores = storeQuery.data ?? EMPTY_STORES;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const errorMessage = error;
  const [suggested, setSuggested] = useState<string | null>(null);
  const [addressDraft, setAddressDraft] = useState<{
    userId: string | null;
    value: string;
  } | null>(null);
  const authUserId = authUser?.user_id ?? null;
  // The logged-in user may be restored asynchronously. Read their address
  // until they start typing; never overwrite a manual edit or reuse it for
  // another account.
  const address =
    addressDraft?.userId === authUserId
      ? addressDraft.value
      : (authUser?.address?.trim() ?? "");
  const [resolvedAddress, setResolvedAddress] = useState("");

  const choose = useCallback((storeId: string) => {
    selectStore(storeId);
    setOpen(false);
    setError("");
  }, []);

  const recommend = useCallback(
    (
      list: ActiveStore[],
      askPermission: boolean,
      isActive: () => boolean = () => true,
    ) => {
      if (!list.length) return;
      if (!navigator.geolocation) {
        if (askPermission) setError("Trình duyệt không hỗ trợ vị trí.");
        return;
      }

      const locate = () => {
        if (!isActive()) return;
        if (askPermission) {
          setBusy(true);
          setError("");
        }
        navigator.geolocation.getCurrentPosition(
          (position) => {
            if (!isActive()) return;
            const closest = nearestStore(list, position.coords);
            if (!closest) {
              if (askPermission)
                setError("Chưa có cửa hàng nào có tọa độ hợp lệ.");
            } else {
              setSuggested(closest.store.store_id);
              // Do not replace a saved, valid store choice with a GPS suggestion.
              const saved = selectedStoreId();
              if (!list.some((store) => store.store_id === saved)) {
                selectStore(closest.store.store_id);
              }
            }
            if (askPermission) setBusy(false);
          },
          () => {
            if (!isActive()) return;
            if (askPermission) {
              setError(
                "Không lấy được vị trí. Bạn có thể chọn cửa hàng thủ công.",
              );
              setBusy(false);
            }
          },
          { enableHighAccuracy: false, timeout: 9000, maximumAge: 60_000 },
        );
      };

      if (askPermission) {
        // The user clicked the GPS button: permission may be requested here.
        locate();
        return;
      }

      // Auto-suggest only when permission has already been granted. Do not prompt on mount.
      if (!("permissions" in navigator)) return;
      void navigator.permissions
        .query({ name: "geolocation" })
        .then((permission) => {
          if (permission.state === "granted" && isActive()) locate();
        })
        .catch(() => {});
    },
    [],
  );

  useEffect(() => {
    if (!storeQuery.isSuccess) return;
    let active = true;
    const saved = selectedStoreId();
    const chosen =
      stores.find((store) => store.store_id === saved) ??
      (stores.length === 1 ? stores[0] : null);
    if (chosen) {
      if (saved !== chosen.store_id) selectStore(chosen.store_id);
    } else if (saved) {
      // A deleted/disabled store must not remain the tenant for later requests.
      clearSelectedStore();
    }
    if (stores.length > 1) {
      void Promise.resolve().then(() => {
        if (active) recommend(stores, false, () => active);
      });
    }
    return () => {
      active = false;
    };
  }, [recommend, stores, storeQuery.isSuccess, storeQuery.dataUpdatedAt]);

  const locateFromAddress = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!address.trim()) return;
    setBusy(true);
    setError("");
    try {
      const coordinates =
        /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(
          address.trim(),
        );
      if (coordinates) {
        const latitude = Number(coordinates[1]),
          longitude = Number(coordinates[2]);
        if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180)
          throw new Error("Tọa độ không hợp lệ.");
        const closest = nearestStore(stores, { latitude, longitude });
        if (!closest) throw new Error("Cửa hàng chưa có tọa độ hợp lệ.");
        setSuggested(closest.store.store_id);
        setResolvedAddress(`Tọa độ ${latitude}, ${longitude}`);
        return;
      }
      const response = await fetch(
        `/api/geocode?q=${encodeURIComponent(address.trim())}`,
        { cache: "no-store" },
      );
      const payload = (await response.json()) as {
        items?: Array<{ latitude: number; longitude: number; label: string }>;
        error?: string;
      };
      if (!response.ok)
        throw new Error(payload.error ?? "Không thể tra cứu địa chỉ");
      const location = payload.items?.[0];
      if (!location)
        throw new Error(
          "Không tìm thấy địa chỉ. Hãy thêm phường, quận và thành phố.",
        );
      const closest = nearestStore(stores, location);
      if (!closest) throw new Error("Cửa hàng chưa có tọa độ hợp lệ.");
      setResolvedAddress(location.label);
      setSuggested(closest.store.store_id);
      // Suggestion only: changing store is always confirmed by the customer.
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Không tìm thấy địa chỉ",
      );
    } finally {
      setBusy(false);
    }
  };

  const chosen = stores.find((store) => store.store_id === id);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  const formatStoreAddress = (store: ActiveStore) => {
    const base = (store.address ?? "").trim();
    const parts = [base];
    const normalizedBase = base.toLowerCase();
    for (const part of [store.ward, store.district, store.city]) {
      const value = (part ?? "").trim();
      if (!value) continue;
      if (normalizedBase.includes(value.toLowerCase())) continue;
      if (!parts.some((existing) => existing.toLowerCase() === value.toLowerCase())) {
        parts.push(value);
      }
    }
    return parts.filter(Boolean).join(", ");
  };

  const inDialog = Boolean(portalHost);

  const modal = open ? (
    <div
      className={`gp-animate-backdrop ${
        inDialog
          ? "absolute inset-0 z-[5000] flex items-end justify-center bg-slate-950/45 p-3 sm:items-center"
          : "fixed inset-0 z-[5000] flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-5"
      }`}
      onClick={() => setOpen(false)}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Chọn cửa hàng"
        onClick={(event) => event.stopPropagation()}
        className={`gp-animate-modal w-full overflow-auto border border-[color:var(--gp-outline)] bg-[var(--gp-surface)] text-[color:var(--gp-on-surface)] shadow-2xl ${
          inDialog
            ? "max-h-full rounded-2xl p-5"
            : "max-h-[85vh] max-w-lg rounded-t-3xl p-6 sm:rounded-3xl"
        }`}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-black text-[color:var(--gp-on-surface)]" style={{ fontSize: "var(--gp-customer-type-dialog-title-size)", fontWeight: "var(--gp-customer-type-heading-weight)" }}>
            Mua sắm tại cửa hàng
          </h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Đóng"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[color:var(--gp-muted-text)] hover:bg-[var(--gp-surface-muted)]"
          >
            <X size={20} />
          </button>
        </div>
        <p className="mt-2 text-sm text-[color:var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-size-14)" }}>
          Giá và tồn kho có thể khác nhau giữa các cửa hàng.
        </p>
        <button
          type="button"
          onClick={() => recommend(stores, true)}
          disabled={busy || stores.length === 0}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--gp-accent-soft)] py-3 font-semibold text-[color:var(--gp-accent-text)] disabled:opacity-50" style={{ fontSize: "var(--gp-customer-type-size-14)", fontWeight: "var(--gp-customer-type-label-weight)" }}
        >
          <LocateFixed size={18} />
          {busy ? "Đang tìm cửa hàng..." : "Gợi ý cửa hàng gần tôi"}
        </button>
        <form
          onSubmit={(event) => void locateFromAddress(event)}
          className="mt-3 flex flex-col gap-2 sm:flex-row"
        >
          <label htmlFor="manual-address" className="sr-only">
            Nhập vị trí của bạn
          </label>
          <input
            id="manual-address"
            value={address}
            onChange={(event) => {
              setAddressDraft({
                userId: authUserId,
                value: event.target.value,
              });
              setResolvedAddress("");
              setSuggested(null);
              setError("");
            }}
            placeholder="Nhập địa chỉ của bạn..."
            autoComplete="street-address"
            maxLength={160}
            className="min-w-0 flex-1 rounded-xl border border-[color:var(--gp-outline)] bg-[var(--gp-surface-muted)] px-3 py-3 text-sm text-[color:var(--gp-on-surface)] focus:border-[color:var(--gp-accent-ring)] focus:outline-none" style={{ fontSize: "var(--gp-customer-type-size-14)" }}
          />
          <button
            type="submit"
            disabled={busy || !address.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--gp-primary)] px-4 py-3 text-sm font-bold text-[color:var(--gp-on-primary)] disabled:opacity-50" style={{ fontSize: "var(--gp-customer-type-size-14)", fontWeight: "var(--gp-customer-type-button-weight)" }}
          >
            <Search size={17} />
            Tìm địa chỉ
          </button>
        </form>
        <p className="mt-2 text-xs text-[color:var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-size-12)" }}>
          {authUser?.address?.trim() && addressDraft?.userId !== authUserId
            ? "Đã điền địa chỉ từ hồ sơ. Bạn có thể sửa và bấm Tìm địa chỉ để nhận gợi ý cửa hàng gần nhất. "
            : "Nhập địa chỉ của bạn để nhận gợi ý cửa hàng gần nhất. "}
          Bạn vẫn tự chọn cửa hàng bên dưới.
        </p>
        {resolvedAddress && (
          <p className="mt-2 text-sm text-[color:var(--gp-accent-text)]" style={{ fontSize: "var(--gp-customer-type-size-14)" }}>
            Địa chỉ tìm thấy: {resolvedAddress}
          </p>
        )}
        {errorMessage && (
          <p role="alert" className="mt-3 text-sm text-[color:var(--gp-danger)]" style={{ fontSize: "var(--gp-customer-type-size-14)" }}>
            {errorMessage}
          </p>
        )}
        {storeQuery.isPending ? (
          <CustomerReadFeedback className="mt-4" message="Đang tải danh sách cửa hàng…" />
        ) : storeQuery.isError ? (
          <CustomerReadFeedback className="mt-4" error message={stores.length ? "Chưa cập nhật được danh sách cửa hàng. Danh sách đã tải vẫn được giữ lại." : "Không tải được danh sách cửa hàng."} pending={storeQuery.isFetching} onRetry={() => void storeQuery.refetch()} />
        ) : null}
        <ul className="mt-4 space-y-3">
          {stores.map((store) => (
            <li key={store.store_id}>
              <button
                type="button"
                onClick={() => choose(store.store_id)}
                className={`flex w-full items-start gap-3 rounded-2xl border p-4 text-left ${id === store.store_id ? "border-[color:var(--gp-accent-ring)] bg-[var(--gp-accent-soft)]" : "border-[color:var(--gp-outline)] hover:bg-[var(--gp-surface-muted)]"}`}
              >
                <StoreIcon
                  size={20}
                  className="mt-1 shrink-0 text-emerald-600"
                />
                <span>
                  <span className="block font-bold text-[color:var(--gp-on-surface)]" style={{ fontSize: "var(--gp-customer-type-store-name-size)", fontWeight: "var(--gp-customer-type-label-weight)" }}>
                    {store.name}
                    {suggested === store.store_id && (
                      <span className="ml-2 rounded-full bg-lime-200 px-2 py-0.5 text-xs text-emerald-900" style={{ fontSize: "var(--gp-customer-type-size-12)" }}>
                        Gần bạn nhất
                      </span>
                    )}
                  </span>
                  <span className="mt-1 block text-xs text-[color:var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-size-12)" }}>
                    {formatStoreAddress(store)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {storeQuery.isSuccess && stores.length === 0 && (
          <p className="py-6 text-center text-[color:var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-size-14)" }}>
            Không có cửa hàng đang hoạt động.
          </p>
        )}
      </section>
    </div>
  ) : null;

  return (
    <div ref={triggerRef} className="relative w-full">
      <button
        type="button"
        onClick={() => {
          const host = triggerRef.current?.closest("dialog") ?? null;
          setPortalHost(host instanceof HTMLElement ? host : null);
          setOpen(true);
        }}
        className="flex w-full items-center justify-center gap-2 rounded-xl px-2 py-2 text-sm font-semibold text-[color:var(--gp-on-surface)] hover:bg-[var(--gp-accent-soft)]"
        aria-label="Chọn cửa hàng mua sắm" style={{ fontSize: "var(--gp-customer-type-size-14)", fontWeight: "var(--gp-customer-type-label-weight)" }}
      >
        <MapPin size={18} className="shrink-0 text-emerald-600" />
        <span className="max-w-[230px] truncate">
          {chosen?.name || "Chọn cửa hàng mua sắm"}
        </span>
        <ChevronDown size={17} />
      </button>
      {modal && typeof document !== "undefined"
        ? createPortal(modal, portalHost ?? document.body)
        : null}
    </div>
  );
}
