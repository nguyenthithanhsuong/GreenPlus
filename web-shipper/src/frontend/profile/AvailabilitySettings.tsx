"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, LoaderCircle, Store } from "lucide-react";
import styles from "./Profile.module.css";

type Item = {
  store_id: string;
  name: string;
  available: boolean;
  updated_at: string | null;
};

export default function AvailabilitySettings() {
  const [items, setItems] = useState<Item[]>([]);
  const [pending, setPending] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const locked = useRef(false);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    const response = await fetch("/api/shipper/availability", {
      cache: "no-store",
      signal,
    });
    const data = await response.json();
    if (!response.ok)
      throw new Error(data.error || "Không tải được trạng thái nhận đơn.");
    if (!signal.aborted) setItems(data.items ?? []);
  }, []);

  const refresh = useCallback(async () => {
    if (locked.current) return;
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setLoading(true);
    setError("");
    setNotice("");
    try {
      await load(request.signal);
    } catch (e) {
      if (!request.signal.aborted)
        setError(e instanceof Error ? e.message : "Không tải được trạng thái.");
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void Promise.resolve().then(refresh);
    return () => controller.current?.abort();
  }, [refresh]);

  async function toggle(item: Item) {
    if (locked.current || loading || error) return;
    locked.current = true;
    const request = new AbortController();
    controller.current = request;
    setPending(item.store_id);
    setNotice("");
    setError("");
    let saved = false;
    try {
      const response = await fetch("/api/shipper/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId: item.store_id,
          available: !item.available,
        }),
        signal: request.signal,
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Không lưu được trạng thái nhận đơn.");
      saved = true;
      // Re-read the authoritative value; never present a guessed state as saved.
      await load(request.signal);
      if (!request.signal.aborted)
        setNotice(
          `${item.name}: ${item.available ? "đã tạm nghỉ" : "đã sẵn sàng nhận đơn"}.`,
        );
    } catch (e) {
      if (!request.signal.aborted)
        setError(
          saved
            ? "Đã gửi thay đổi nhưng chưa tải lại được trạng thái. Hãy tải lại để kiểm tra trước khi thao tác tiếp."
            : e instanceof Error
              ? e.message
              : "Chưa xác nhận được kết quả. Hãy tải lại để kiểm tra.",
        );
    } finally {
      locked.current = false;
      if (!request.signal.aborted) setPending("");
    }
  }

  return (
    <section
      className={styles.card}
      aria-label="Trạng thái nhận đơn"
      aria-busy={loading || !!pending}
    >
      <h2 className={styles.sectionTitle}>
        <Store size={19} aria-hidden="true" /> Sẵn sàng nhận đơn
      </h2>
      <p className={styles.description}>
        Bật tại cửa hàng bạn có thể nhận nhiệm vụ. Tạm nghỉ vẫn giữ các đơn đã
        được phân công.
      </p>
      {error && (
        <div className="gp-alert mt-3" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="gp-secondary-button"
            onClick={() => void refresh()}
            disabled={!!pending}
          >
            Tải lại trạng thái
          </button>
        </div>
      )}
      {loading ? (
        <p className={styles.inlineStatus} role="status">
          <LoaderCircle size={17} className="animate-spin" /> Đang tải trạng
          thái…
        </p>
      ) : items.length ? (
        <div className={styles.availabilityList}>
          {items.map((item) => (
            <div key={item.store_id} className={styles.availabilityRow}>
              <div>
                <strong>{item.name}</strong>
                <p>
                  {error
                    ? "Cần tải lại để xác nhận trạng thái"
                    : item.available
                      ? "Có thể nhận nhiệm vụ mới"
                      : "Tạm dừng nhận nhiệm vụ mới"}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-label={`Sẵn sàng tại ${item.name}`}
                aria-checked={item.available}
                disabled={!!pending || !!error}
                className={styles.switch}
                onClick={() => void toggle(item)}
              >
                {pending === item.store_id ? (
                  <LoaderCircle
                    size={18}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <span className={styles.switchTrack} aria-hidden="true" />
                )}
                {pending === item.store_id
                  ? "Đang lưu…"
                  : item.available
                    ? "Sẵn sàng"
                    : "Tạm nghỉ"}
              </button>
            </div>
          ))}
        </div>
      ) : (
        !error && (
          <p className={styles.description}>
            Bạn chưa được phân công vào cửa hàng đang hoạt động.
          </p>
        )
      )}
      {notice && (
        <p role="status" className={styles.inlineStatus}>
          <CheckCircle2 size={17} aria-hidden="true" />
          {notice}
        </p>
      )}
    </section>
  );
}
