"use client";

import dynamic from "next/dynamic";
import ShipperShell from "../shared/ShipperShell";
import { LoaderCircle } from "lucide-react";

const ScanScreen = dynamic(() => import("./Scan"), {
  ssr: false,
  loading: () => (
    <ShipperShell
      title="Tra cứu mã đơn"
      description="Quét QR hoặc nhập mã của đơn hàng được phân công"
      icon="scan"
    >
      <div className="gp-card flex items-center gap-2 p-4" role="status">
        <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />{" "}
        Đang mở tra cứu…
      </div>
    </ShipperShell>
  ),
});

export default function LazyScan({
  initialOrderId = "",
}: {
  initialOrderId?: string;
}) {
  return <ScanScreen initialOrderId={initialOrderId} />;
}
