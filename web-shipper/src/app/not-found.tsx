import Link from "next/link";
import { MapPinOff } from "lucide-react";
import styles from "../frontend/shared/StatusPage.module.css";
export default function NotFound() {
  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <span className={styles.icon}>
          <MapPinOff size={26} aria-hidden="true" />
        </span>
        <h1>Không tìm thấy trang</h1>
        <p>
          Trang này không còn khả dụng. Vui lòng quay lại danh sách đơn giao để
          tiếp tục.
        </p>
        <Link href="/" className={styles.link}>
          Về đơn giao
        </Link>
      </section>
    </main>
  );
}
