"use client";

import { useEffect, type RefObject } from "react";

// Keep mobile composers above the keyboard on browsers that only resize the
// visual viewport. Browsers that resize the layout viewport naturally use 0.
export function useVisualViewportBottom(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      ref.current?.style.setProperty(
        "--gp-composer-bottom",
        `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`,
      );
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, [ref]);
}
