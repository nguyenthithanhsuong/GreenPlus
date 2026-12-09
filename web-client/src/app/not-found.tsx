import typography from "../../frontend/shared/CustomerFallbackTypography.module.css";
import Link from "next/link";
export default function NotFound() {
  return (
    <main className={`${typography.page} gp-canvas flex min-h-dvh items-center justify-center px-5`}>
      <section className="gp-card w-full max-w-md p-8 text-center">
        <h1 className="text-2xl font-bold">Không tìm thấy trang</h1>
        <p className="my-4">
          Trang này không còn khả dụng. Bạn có thể quay lại trang chủ để tiếp
          tục mua sắm.
        </p>
        <Link href="/dashboard" className="gp-primary-button inline-flex">
          Về trang chủ
        </Link>
      </section>
    </main>
  );
}
