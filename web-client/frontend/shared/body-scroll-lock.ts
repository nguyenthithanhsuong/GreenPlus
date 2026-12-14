let activeScrollLocks = 0;

/**
 * Reference-counted body scroll lock safe for stacked modals/drawers.
 * Always resets body overflow cleanly when the last overlay unmounts.
 */
export function acquireBodyScrollLock(): () => void {
  if (typeof document === "undefined") {
    return () => {};
  }
  activeScrollLocks += 1;
  if (activeScrollLocks === 1) {
    document.body.style.overflow = "hidden";
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeScrollLocks = Math.max(0, activeScrollLocks - 1);
    if (activeScrollLocks === 0) {
      document.body.style.overflow = "";
    }
  };
}
