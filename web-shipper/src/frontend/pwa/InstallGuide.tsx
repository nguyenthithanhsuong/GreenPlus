"use client";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Monitor,
  Smartphone,
  WifiOff,
} from "lucide-react";
import { useShipperPwa } from "../../app/PwaRegister";
import styles from "./InstallGuide.module.css";

export default function InstallGuide({ back }: { back: string }) {
  const pwa = useShipperPwa();
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Image src="/greenplus.ico" width={30} height={30} unoptimized alt="" />
        <strong>
          GreenPlus <small>SHIPPER</small>
        </strong>
      </header>
      <Link href={back} className={styles.back}>
        <ArrowLeft size={18} aria-hidden="true" />
        {back === "/profile"
          ? "Về Cá nhân"
          : back === "/login"
            ? "Về đăng nhập"
            : "Về đơn giao"}
      </Link>
      <h1>Cài ứng dụng Shipper</h1>
      <p className={styles.intro}>
        Mở GreenPlus nhanh từ màn hình chính, tiếp tục sử dụng tài khoản giao
        hàng hiện có.
      </p>
      <section className={styles.install} aria-label="Cài ứng dụng">
        {pwa.installed && pwa.ready ? (
          <>
            <CheckCircle2 size={26} aria-hidden="true" />
            <h2>Bạn đang dùng ứng dụng Shipper</h2>
            <p>Có thể mở lại ứng dụng từ biểu tượng GreenPlus trên thiết bị.</p>
          </>
        ) : (
          <>
            <Download size={26} aria-hidden="true" />
            <h2>Thêm GreenPlus vào thiết bị</h2>
            <p>
              {!pwa.ready
                ? "Đang kiểm tra trình duyệt…"
                : pwa.canInstall
                  ? "Trình duyệt đã sẵn sàng để cài ứng dụng."
                  : "Nếu không có nút cài, hãy làm theo hướng dẫn dành cho thiết bị bên dưới."}
            </p>
            {pwa.canInstall && (
              <button
                type="button"
                disabled={pwa.installing || !pwa.online}
                onClick={() => void pwa.install()}
              >
                {pwa.installing ? "Đang mở cài đặt…" : "Cài GreenPlus Shipper"}
              </button>
            )}
          </>
        )}
        {pwa.message && <p role="status">{pwa.message}</p>}
      </section>
      <div className={styles.grid}>
        {[
          {
            title: "Android",
            icon: Smartphone,
            steps: [
              "Mở GreenPlus bằng Chrome.",
              "Mở menu ⋮, chọn Cài đặt ứng dụng hoặc Thêm vào màn hình chính nếu có.",
              "Xác nhận rồi mở biểu tượng GreenPlus trên màn hình chính.",
            ],
          },
          {
            title: "iPhone / iPad",
            icon: Smartphone,
            steps: [
              "Mở GreenPlus bằng Safari.",
              "Bấm Chia sẻ, chọn Thêm vào Màn hình chính.",
              "Bấm Thêm rồi mở GreenPlus từ màn hình chính.",
            ],
          },
          {
            title: "Máy tính",
            icon: Monitor,
            steps: [
              "Mở GreenPlus bằng Chrome hoặc Edge.",
              "Tìm biểu tượng cài ứng dụng trên thanh địa chỉ hoặc mục Cài đặt ứng dụng trong menu.",
              "Nếu chưa có tùy chọn cài, bạn vẫn sử dụng đầy đủ qua trình duyệt.",
            ],
          },
        ].map(({ title, icon: Icon, steps }) => (
          <section key={title} className={styles.card}>
            <h2>
              <Icon size={19} aria-hidden="true" />
              {title}
            </h2>
            <ol>
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      <aside className={styles.card}>
        <h2>
          <WifiOff size={19} aria-hidden="true" />
          Khi mất kết nối
        </h2>
        <p>
          Đăng nhập, tải bản đồ, gửi tin nhắn và xác nhận giao hàng cần
          Internet. Ứng dụng không tự gửi lại thao tác khi có mạng; hãy kiểm tra
          kết quả trước khi thử lại.
        </p>
        <p>
          Camera và vị trí chỉ được sử dụng khi bạn cho phép. Khi có phiên bản
          mới, hãy hoàn tất công việc đang làm trước khi bấm cập nhật.
        </p>
      </aside>
    </main>
  );
}
