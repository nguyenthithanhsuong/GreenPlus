"use client";

import { useSyncExternalStore } from "react";
import LiveSupportView from "../../../../../packages/support-ui/LiveSupportView";
import NavigationBar from "../../../../frontend/dashboard/components/NavigationBar";
import StorefrontPageHeader from "../../../../frontend/shared/components/StorefrontPageHeader";
import {
  selectedStoreId,
  STORE_CHANGE_EVENT,
} from "@/lib/stores/store-selection";

const subscribe = (notify: () => void) => {
  window.addEventListener(STORE_CHANGE_EVENT, notify);
  return () => window.removeEventListener(STORE_CHANGE_EVENT, notify);
};

export default function CustomerLiveSupport() {
  const storeId = useSyncExternalStore(subscribe, selectedStoreId, () => null);

  return (
    <div className="min-h-dvh bg-[var(--gp-canvas)] text-[var(--gp-on-surface)]">
      <div className="mx-auto flex min-h-dvh max-w-[var(--gp-shell-max-width)] flex-col">
        <StorefrontPageHeader
          title="Nhắn trực tiếp cửa hàng"
          description="Trao đổi trực tiếp với nhân viên tại cửa hàng bạn đang chọn."
          backHref="/dashboard"
          backLabel="Quay lại Trang chủ"
        />
        <main className="flex-1 px-[var(--gp-screen-content-padding)] pb-28 pt-5 lg:pb-12">
          <LiveSupportView
            key={storeId ?? "no-store"}
            storeId={storeId}
            ready={Boolean(storeId)}
          />
        </main>
        <NavigationBar />
      </div>
    </div>
  );
}
