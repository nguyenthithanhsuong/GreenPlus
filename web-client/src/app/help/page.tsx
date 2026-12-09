import typography from "../../../frontend/ai/CustomerSupportTypography.module.css";
import Link from "next/link";
import StorefrontPageHeader from "../../../frontend/shared/components/StorefrontPageHeader";
import CustomerSupportLink from "../../../frontend/shared/components/CustomerSupportLink";

const items = [
  {
    title: "Mua hàng và theo dõi",
    text: "Chọn cửa hàng, thêm sản phẩm vào giỏ và kiểm tra địa chỉ, phí vận chuyển trước khi xác nhận đơn.",
    href: "/orders",
    label: "Xem đơn hàng",
  },
  {
    title: "Tra cứu nguồn gốc",
    text: "Dùng mã QR trên bao bì để tra cứu lô hàng và thời hạn sử dụng trước khi sử dụng sản phẩm.",
    href: "/profile/scan-batch",
    label: "Quét mã QR",
  },
  {
    title: "Hỏi trợ lý GreenPlus",
    text: "Trợ lý giải đáp nhanh từ thông tin cửa hàng. Nếu cần hỗ trợ thêm, bạn có thể nhắn trực tiếp nhân viên.",
    href: "/ai/chat",
    label: "Mở trợ lý",
  },
  {
    title: "Nhắn trực tiếp cho cửa hàng",
    text: "Trao đổi trực tiếp với nhân viên tại cửa hàng bạn đang chọn mà không cần có sẵn đơn hàng.",
    href: "/support/live",
    label: "Nhắn nhân viên",
  },
  {
    title: "Khiếu nại và phản hồi",
    text: "Gửi phản hồi có mô tả rõ ràng, kèm hình ảnh và đơn hàng liên quan để được xử lý nhanh chóng.",
    href: "/complaints",
    label: "Gửi khiếu nại",
  },
];

export default function HelpPage() {
  return (
    <div className={`${typography.page} min-h-dvh bg-[var(--gp-canvas)] text-[var(--gp-on-surface)]`}>
      <div className="mx-auto max-w-[var(--gp-shell-max-width)]">
        <StorefrontPageHeader
          title="Trung tâm trợ giúp"
          description="Hướng dẫn mua hàng, tra cứu nguồn gốc và liên hệ hỗ trợ."
          backHref="/dashboard"
          backLabel="Quay lại Trang chủ"
        />
        <main className="px-[var(--gp-screen-content-padding)] pb-28 pt-5 md:pb-14">
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {items.map((item) => {
              const ItemLink = item.href === "/support/live" ? CustomerSupportLink : Link;
              return (
                <article
                  key={item.title}
                  className="flex flex-col rounded-2xl border border-[var(--gp-outline)] bg-[var(--gp-surface)] p-6"
                >
                  <h2 className="text-lg font-bold text-[var(--gp-on-surface)]" style={{ fontSize: "var(--gp-customer-type-support-section-size)", fontWeight: "var(--gp-customer-type-heading-weight)" }}>
                    {item.title}
                  </h2>
                  <p className="mt-2.5 flex-1 text-sm leading-6 text-[var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-support-body-size)" }}>
                    {item.text}
                  </p>
                  <ItemLink
                    className="mt-5 inline-flex self-start rounded-xl bg-[var(--gp-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--gp-on-primary)] transition hover:opacity-95"
                    href={item.href} style={{ fontSize: "var(--gp-customer-type-support-body-size)", fontWeight: "var(--gp-customer-type-label-weight)" }}
                  >
                    {item.label}
                  </ItemLink>
                </article>
              );
            })}
          </div>
        </main>
      </div>
    </div>
  );
}
