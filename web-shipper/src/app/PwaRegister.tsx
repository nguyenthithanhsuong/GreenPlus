"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Download, RefreshCw, WifiOff } from "lucide-react";
import Modal from "../frontend/shared/Modal";
import styles from "./PwaRegister.module.css";

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
type State = {
  ready: boolean;
  online: boolean;
  installed: boolean;
  canInstall: boolean;
  installing: boolean;
  message: string;
  install: () => Promise<void>;
};
const PwaContext = createContext<State | null>(null);
export function useShipperPwa() {
  const state = useContext(PwaContext);
  if (!state) throw new Error("PWA provider is missing");
  return state;
}
const subscribeOnline = (fn: () => void) => {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
};
const subscribeDisplay = (fn: () => void) => {
  const media = matchMedia("(display-mode: standalone)");
  media.addEventListener("change", fn);
  return () => media.removeEventListener("change", fn);
};
const onlineSnapshot = () => navigator.onLine;
const installedSnapshot = () =>
  matchMedia("(display-mode: standalone)").matches ||
  !!(navigator as Navigator & { standalone?: boolean }).standalone;
const trueSnapshot = () => true,
  falseSnapshot = () => false,
  subscribeStatic = () => () => {};

/** Install is deliberate on /install; status notices occupy layout space, never float over work. */
export default function PwaRegister({ children }: { children: ReactNode }) {
  const ready = useSyncExternalStore(
    subscribeStatic,
    trueSnapshot,
    falseSnapshot,
  );
  const online = useSyncExternalStore(
    subscribeOnline,
    onlineSnapshot,
    trueSnapshot,
  );
  const standalone = useSyncExternalStore(
    subscribeDisplay,
    installedSnapshot,
    falseSnapshot,
  );
  const eventRef = useRef<InstallEvent | null>(null),
    installLock = useRef(false),
    updateLock = useRef(false),
    reload = useRef(false);
  const [canInstall, setCanInstall] = useState(false),
    [installed, setInstalled] = useState(false),
    [installing, setInstalling] = useState(false),
    [message, setMessage] = useState("");
  const [updateReady, setUpdateReady] = useState(false),
    [confirmUpdate, setConfirmUpdate] = useState(false),
    [updating, setUpdating] = useState(false);

  useEffect(() => {
    let cancelled = false,
      registration: ServiceWorkerRegistration | undefined;
    const cleanups: Array<() => void> = [];
    const onPrompt = (event: Event) => {
      event.preventDefault();
      eventRef.current = event as InstallEvent;
      setCanInstall(true);
      setMessage("");
    };
    const onInstalled = () => {
      eventRef.current = null;
      setCanInstall(false);
      setInstalled(true);
      setMessage("Đã cài GreenPlus Shipper.");
    };
    const onController = () => {
      if (reload.current) window.location.reload();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible")
        void registration?.update().catch(() => undefined);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    document.addEventListener("visibilitychange", onVisible);
    const register = async () => {
      if (
        process.env.NODE_ENV !== "production" ||
        !("serviceWorker" in navigator)
      )
        return;
      try {
        registration = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });
        if (cancelled) return;
        const check = () => {
          if (
            !cancelled &&
            registration?.waiting &&
            navigator.serviceWorker.controller
          )
            setUpdateReady(true);
        };
        const found = () => {
          const worker = registration?.installing;
          if (!worker) return;
          const change = () => {
            if (worker.state === "installed") check();
          };
          worker.addEventListener("statechange", change);
          cleanups.push(() =>
            worker.removeEventListener("statechange", change),
          );
        };
        check();
        registration.addEventListener("updatefound", found);
        cleanups.push(() =>
          registration?.removeEventListener("updatefound", found),
        );
        navigator.serviceWorker.addEventListener(
          "controllerchange",
          onController,
        );
        void registration.update().catch(() => undefined);
      } catch {
        /* An unavailable worker must not block login or delivery work. */
      }
    };
    if (document.readyState === "complete") void register();
    else window.addEventListener("load", register, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener("load", register);
      document.removeEventListener("visibilitychange", onVisible);
      navigator.serviceWorker?.removeEventListener(
        "controllerchange",
        onController,
      );
      cleanups.forEach((fn) => fn());
    };
  }, []);

  async function install() {
    if (installLock.current || !online) return;
    const event = eventRef.current;
    if (!event) return;
    installLock.current = true;
    eventRef.current = null;
    setCanInstall(false);
    setInstalling(true);
    setMessage("");
    try {
      await event.prompt();
      const choice = await event.userChoice;
      setMessage(
        choice.outcome === "accepted"
          ? "Đã gửi yêu cầu cài đặt. Khi hoàn tất, bạn có thể mở Shipper từ màn hình chính."
          : "Bạn có thể cài sau bằng menu của trình duyệt.",
      );
    } catch {
      setMessage("Chưa mở được cài đặt. Hãy dùng hướng dẫn bên dưới.");
    } finally {
      installLock.current = false;
      setInstalling(false);
    }
  }
  async function update() {
    if (updateLock.current || reload.current || !online) return;
    updateLock.current = true;
    setUpdating(true);
    setMessage("");
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      if (!registration?.waiting) {
        setUpdateReady(false);
        setConfirmUpdate(false);
        setMessage("Chưa có bản cập nhật sẵn sàng. Hãy thử lại sau.");
        return;
      }
      reload.current = true;
      registration.waiting.postMessage({ type: "SKIP_WAITING" });
      setConfirmUpdate(false);
    } catch {
      reload.current = false;
      setMessage(
        "Chưa cập nhật được ứng dụng. Các thao tác đang làm vẫn được giữ trên trang.",
      );
    } finally {
      updateLock.current = false;
      if (!reload.current) setUpdating(false);
    }
  }
  return (
    <PwaContext.Provider
      value={{
        ready,
        online,
        installed: standalone || installed,
        canInstall,
        installing,
        message,
        install,
      }}
    >
      {!online ? (
        <div role="status" className={styles.notice}>
          <WifiOff size={18} aria-hidden="true" />
          <p>
            <strong>Đang mất kết nối</strong>
            <span>
              Cần có mạng để gửi tin nhắn và xác nhận giao hàng. Chưa có thao
              tác nào được tự gửi lại.
            </span>
          </p>
        </div>
      ) : updateReady ? (
        <div role="status" className={styles.notice}>
          <Download size={18} aria-hidden="true" />
          <p>
            <strong>{updating ? "Đang cập nhật ứng dụng…" : "Có phiên bản Shipper mới"}</strong>
            <span>{updating ? "Ứng dụng sẽ tải lại khi phiên bản mới sẵn sàng." : "Hãy hoàn tất thao tác đang làm trước khi cập nhật."}</span>
          </p>
          <button type="button" disabled={updating} onClick={() => setConfirmUpdate(true)}>
            {updating ? "Đang cập nhật…" : "Cập nhật"}
          </button>
        </div>
      ) : null}
      {children}
      {confirmUpdate && (
        <Modal
          title="Cập nhật ứng dụng?"
          description="Trang sẽ được tải lại"
          icon={RefreshCw}
          onClose={() => {
            if (!updating) setConfirmUpdate(false);
          }}
          footer={
            <>
              <button
                type="button"
                className="gp-secondary-button"
                disabled={updating}
                onClick={() => setConfirmUpdate(false)}
              >
                Để sau
              </button>
              <button
                type="button"
                className="gp-primary-button"
                disabled={updating || !online}
                onClick={() => void update()}
              >
                {updating ? "Đang cập nhật…" : "Cập nhật và tải lại"}
              </button>
            </>
          }
        >
          <p className={styles.confirmText}>
            Hãy lưu nội dung đang nhập và chờ các thao tác giao hàng hoàn tất
            trước khi tiếp tục. Ứng dụng chỉ tải lại sau khi bạn xác nhận.
          </p>
          {message && (
            <p role="status" className={styles.confirmText}>
              {message}
            </p>
          )}
        </Modal>
      )}
    </PwaContext.Provider>
  );
}
