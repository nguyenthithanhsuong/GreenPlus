"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import React, { useContext } from "react";
import { BookOpen, Home, LayoutGrid, Package, UserRound } from "lucide-react";
import { CustomerShellContext } from "../../shared/customer-shell-context";
import {
  SCREEN_MAX_WIDTH_PX,
  SCREEN_SIDE_PADDING_PX,
} from "../../shared/screen.styles";

type NavItem = {
  label: string;
  icon: React.ReactNode;
  href: string;
};

const activeColor = "var(--gp-accent-text, var(--gp-client-accent, #087D3E))";

const styles: {
  navBar: React.CSSProperties;
  navList: React.CSSProperties;
  navItem: React.CSSProperties;
  iconWrapper: React.CSSProperties;
  label: React.CSSProperties;
} = {
  navBar: {
    position: "fixed",
    left: "50%",
    transform: "translateX(-50%)",
    bottom: 0,
    zIndex: 1000,
    width: `calc(100% - (${SCREEN_SIDE_PADDING_PX} * 2))`,
    maxWidth: SCREEN_MAX_WIDTH_PX,
    minHeight: "62px",
    backgroundColor: "var(--gp-surface, #FFFFFF)",
    borderTop: "1px solid var(--gp-outline, #EAEAEA)",
    borderLeft: "1px solid var(--gp-outline, #EAEAEA)",
    borderRight: "1px solid var(--gp-outline, #EAEAEA)",
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    padding: "5px 4px calc(5px + env(safe-area-inset-bottom, 0px))",
    flexShrink: 0,
    boxSizing: "border-box",
  },
  navList: {
    width: "100%",
    display: "grid",
    gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
    gap: "2px",
    alignItems: "center",
  },
  navItem: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "3px",
    minWidth: 0,
    color: "var(--gp-muted-text, #4B5563)",
    fontSize: "var(--gp-customer-type-size-9-5)",
    letterSpacing: "-0.02em",
    fontWeight: "var(--gp-customer-type-weight-500)",
    textDecoration: "none",
  },
  iconWrapper: {
    width: "21px",
    height: "21px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  label: {
    lineHeight: 1.15,
    maxWidth: "100%",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
};

const navItems: NavItem[] = [
  {
    label: "Trang chủ",
    href: "/dashboard",
    icon: <Home size={22} strokeWidth={1.85} aria-hidden="true" />,
  },
  {
    label: "Danh mục",
    href: "/category",
    icon: <LayoutGrid size={22} strokeWidth={1.85} aria-hidden="true" />,
  },
  {
    label: "Đơn hàng",
    href: "/orders",
    icon: <Package size={22} strokeWidth={1.85} aria-hidden="true" />,
  },
  {
    label: "Green Creator",
    href: "/green-creators",
    icon: <BookOpen size={22} strokeWidth={1.85} aria-hidden="true" />,
  },
  {
    label: "Hồ sơ",
    href: "/profile",
    icon: <UserRound size={22} strokeWidth={1.85} aria-hidden="true" />,
  },
];

const NavigationBar = ({ placement = "fixed", className = "" }: {
  placement?: "fixed" | "header";
  className?: string;
}) => {
  const pathname = usePathname();
  const inCustomerShell = useContext(CustomerShellContext);

  if (inCustomerShell && placement === "fixed") return null;

  return (
    <nav className={`gp-client-nav ${className}`} data-placement={placement} aria-label="Điều hướng chính" style={styles.navBar}>
      <div style={styles.navList}>
        {navItems.map((item) => {
          const isActive =
            pathname === item.href ||
            (item.href === "/category" && (pathname.startsWith("/category-products") || pathname.startsWith("/product-detail/"))) ||
            (item.href === "/green-creators" && pathname === "/green-upload") ||
            (item.href === "/profile" && pathname === "/account-security") ||
            (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));

          return (
            <Link
              key={item.label}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              style={{
                ...styles.navItem,
                color: isActive ? activeColor : "var(--gp-muted-text, #4B5563)",
                backgroundColor: isActive ? "var(--gp-accent-soft, transparent)" : "transparent",
                borderRadius: "10px",
                padding: "6px 3px",
                fontWeight: isActive ? "var(--gp-customer-type-weight-700)" : "var(--gp-customer-type-weight-500)",
              }}
            >
              <div
                style={{
                  ...styles.iconWrapper,
                  color: isActive ? activeColor : "var(--gp-on-surface, #111827)",
                }}
              >
                {item.icon}
              </div>
              <span style={styles.label}>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};

export default NavigationBar;
