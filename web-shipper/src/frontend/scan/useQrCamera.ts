"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cameraErrorMessage } from "../../lib/scan-helpers.mjs";
import { decodeQrFrame } from "./qr-decoder";

type Detector = {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue: string }>>;
};
export default function useQrCamera() {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);
  const pending = useRef(false);
  const mounted = useRef(false);
  const [state, setState] = useState<"off" | "requesting" | "scanning">("off");
  const [error, setError] = useState("");

  const release = useCallback(() => {
    generation.current += 1;
    pending.current = false;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }, []);
  const stop = useCallback(() => {
    release();
    if (mounted.current) setState("off");
  }, [release]);
  useEffect(() => {
    mounted.current = true;
    const onVisibility = () => {
      if (document.hidden) stop();
    };
    const onPageHide = () => stop();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      mounted.current = false;
      release();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [release, stop]);

  async function start(onDecoded: (value: string) => void) {
    if (pending.current || stream.current) return;
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      setError(
        "Camera cần HTTPS hoặc localhost. Bạn vẫn có thể chọn ảnh QR hoặc nhập mã bên dưới.",
      );
      return;
    }
    pending.current = true;
    const epoch = ++generation.current;
    const current = () =>
      mounted.current && epoch === generation.current && !document.hidden;
    setState("requesting");
    try {
      const camera = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      // Permission may resolve after cancellation, unmount or another request.
      if (!current()) {
        camera.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = camera;
      camera.getVideoTracks().forEach((track) => {
        track.addEventListener(
          "ended",
          () => {
            if (current()) {
              stop();
              setError(
                "Camera đã ngắt. Hãy bật lại camera, chọn ảnh QR hoặc nhập mã bên dưới.",
              );
            }
          },
          { once: true },
        );
      });
      if (!video.current) {
        stop();
        return;
      }
      video.current.srcObject = camera;
      await video.current.play();
      if (!current()) return;
      pending.current = false;
      setState("scanning");
      let detector: Detector | null = null;
      try {
        const Native = (
          window as unknown as {
            BarcodeDetector?: new (options: { formats: string[] }) => Detector;
          }
        ).BarcodeDetector;
        if (Native) detector = new Native({ formats: ["qr_code"] });
      } catch {
        /* Unsupported native QR format: use the local decoder. */
      }
      const scan = async () => {
        if (!current() || !video.current) return;
        try {
          let value = "";
          if (detector) {
            try {
              value =
                (await detector.detect(video.current))[0]?.rawValue?.trim() ??
                "";
            } catch {
              detector = null;
            }
          }
          if (!current() || !video.current) return;
          if (!value && video.current.readyState >= 2)
            value = await decodeQrFrame(
              video.current,
              video.current.videoWidth,
              video.current.videoHeight,
            );
          if (!current()) return;
          if (value) {
            stop();
            onDecoded(value);
            return;
          }
        } catch {
          /* An unreadable frame is retried, never a second concurrent loop. */
        }
        if (current()) timer.current = setTimeout(() => void scan(), 550);
      };
      timer.current = setTimeout(() => void scan(), 250);
    } catch (e) {
      if (!current()) return;
      stop();
      setError(cameraErrorMessage(e));
    }
  }
  return { video, state, error, clearError: () => setError(""), start, stop };
}
