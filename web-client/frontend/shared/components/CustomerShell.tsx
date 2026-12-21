"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { CustomerShellContext } from "../customer-shell-context";
import QuickCheckoutDrawer from "../../orders/components/QuickCheckoutDrawer";
import CartToastHost from "./CartToastHost";
import CustomerHeader from "./CustomerHeader";
import styles from "../customer-shell.module.css";

const customerSections = new Set([
  "dashboard", "category", "category-products", "product-detail", "cart", "orders",
  "payment", "profile", "green-creators", "green-upload", "group-purchase",
  "subscriptions", "ai", "support", "help", "account-security", "complaints",
]);

export default function CustomerShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (!customerSections.has(pathname.split("/")[1])) return children;

  const hasCustomHeader =
    pathname === "/dashboard" ||
    pathname === "/category" ||
    pathname.startsWith("/category-products/");

  return (
    <CustomerShellContext.Provider value={true}>
      <div className={styles.shell} data-gp-customer-shell>
        {/* Home and catalog pages pass their live search input into the same header. */}
        {!hasCustomHeader && <CustomerHeader />}
        <div className={styles.content}>{children}</div>
        <CartToastHost />
        <QuickCheckoutDrawer />
      </div>
    </CustomerShellContext.Provider>
  );
}
