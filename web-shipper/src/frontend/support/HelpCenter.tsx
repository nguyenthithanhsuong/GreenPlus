"use client";
import Link from "next/link";
import {
  ArrowLeft,
  Headphones,
  MapPinned,
  MessageCircle,
  PackageCheck,
  ChevronRight,
} from "lucide-react";
import ShipperShell from "../shared/ShipperShell";
import {
  supportReturnTo,
  supportReturnAction,
} from "../../lib/support-navigation.mjs";
import { supportCopy } from "./support-copy";
import styles from "./HelpCenter.module.css";

export default function HelpCenter({ returnTo = "/" }: { returnTo?: string }) {
  const back = supportReturnTo(returnTo);
  const returnAction = supportReturnAction(back, "/help");
  const query = "?" + new URLSearchParams({ returnTo: back });
  const items = [
    {
      title: "Nhận và giao hàng",
      icon: PackageCheck,
      text: "Chờ lấy → Đã lấy hàng → Đang giao → Đã giao. Kiểm tra mã đơn và người nhận trước mỗi lần xác nhận.",
      href: "/",
      label: "Xem đơn được phân công",
    },
    {
      title: "Bản đồ và chỉ đường",
      icon: MapPinned,
      text: "Mở Bản đồ tại đơn giao. Khi chờ lấy, chỉ đường tới cửa hàng; sau khi lấy, chỉ đường tới khách. Xe máy/Ô tô được dùng khi mở Google Maps.",
      href: "/",
      label: "Chọn đơn để xem bản đồ",
    },
    {
      title: "Nhắn về một đơn hàng",
      icon: MessageCircle,
      text: "Chọn “Nhắn về đơn này” trên thẻ, bản đồ hoặc kết quả tra cứu. Hội thoại gắn đúng đơn và cửa hàng; khách cùng nhân viên cửa hàng có thể tham gia theo quyền.",
      href: "/support" + query,
      label: "Liên lạc theo đơn",
    },
    {
      title: "Nhờ nhân viên hỗ trợ",
      icon: Headphones,
      text: "Dùng khi cần trợ giúp trong ca giao hàng hoặc có vấn đề ngoài đơn. Nêu rõ tình huống để nhân viên cửa hàng hỗ trợ; gửi tin không tự thay trạng thái đơn hay khoản thanh toán.",
      href: "/support/live" + query,
      label: "Nhắn nhân viên hỗ trợ",
    },
  ];
  return (
    <ShipperShell
      title="Trung tâm trợ giúp"
      description="Chọn đúng cách liên hệ trong ca giao hàng"
      icon="help"
    >
      {returnAction && (
        <Link className={styles.back} href={returnAction.href} prefetch={false}>
          <ArrowLeft size={18} />
          {supportCopy("vi", returnAction.label)}
        </Link>
      )}
      <div className={styles.grid}>
        {items.map(({ icon: Icon, ...item }) => (
          <article className={styles.card} key={item.title}>
            <div className={styles.title}>
              <span>
                <Icon size={21} />
              </span>
              <h2>{item.title}</h2>
            </div>
            <p>{item.text}</p>
            <Link href={item.href} prefetch={false}>
              {item.label}
              <ChevronRight size={17} />
            </Link>
          </article>
        ))}
      </div>
      <aside className={styles.note}>
        <h2>Gọi điện khác với nhắn tin</h2>
        <p>
          Nút Gọi cửa hàng/Gọi khách mở ứng dụng gọi điện của thiết bị. Nếu
          thiết bị không hỗ trợ gọi điện, bạn có thể dùng chức năng Nhắn về đơn
          này để liên lạc.
        </p>
      </aside>
    </ShipperShell>
  );
}
