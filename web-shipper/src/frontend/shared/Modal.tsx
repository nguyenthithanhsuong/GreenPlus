"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import ModalDialog from "./ModalDialog";

export type ModalProps = {
  title: string;
  description?: string;
  icon: LucideIcon;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  layout?: "map";
};

const subscribeToHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export default function Modal(props: ModalProps) {
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    clientSnapshot,
    serverSnapshot,
  );
  return hydrated
    ? createPortal(<ModalDialog {...props} />, document.body)
    : null;
}
