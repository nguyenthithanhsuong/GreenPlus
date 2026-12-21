"use client";

import Link from "next/link";
import { Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ClipboardList,
  ScanLine,
  UserRound,
  BrainCircuit,
  MessageCircle,
} from "lucide-react";
import styles from "./NavigationBar.module.css";

const items = [
  { href: "/", label: "Đơn giao", icon: ClipboardList },
  { href: "/scan", label: "Tra cứu", icon: ScanLine },
  { href: "/ai/chat", label: "Trợ lý", icon: BrainCircuit },
  { href: "/support", label: "Liên lạc", icon: MessageCircle },
  { href: "/profile", label: "Cá nhân", icon: UserRound },
];

function NavigationLinks({ source }: { source: string }) {
  const pathname = usePathname();
  const router = useRouter();
  return (
    <div>
      <p className={styles.heading}>KHÔNG GIAN GIAO HÀNG</p>
      <div className={styles.list}>
        {items.map(({ href, label, icon: Icon }) => {
          const active =
            href === "/"
              ? pathname === "/"
              : pathname === href ||
                pathname.startsWith(`${href}/`) ||
                (href === "/profile" && pathname === "/account-security");
          return (
            <Link
              key={href}
              href={
                href === "/support" && !pathname.startsWith("/support")
                  ? "/support?" + new URLSearchParams({ returnTo: source })
                  : href
              }
              prefetch={href === "/support" ? false : undefined}
              onClick={(event) => {
                if (
                  href !== "/support" ||
                  pathname.startsWith("/support") ||
                  event.ctrlKey ||
                  event.metaKey ||
                  event.shiftKey ||
                  event.altKey
                )
                  return;
                event.preventDefault();
                router.push(
                  "/support?" +
                    new URLSearchParams({
                      returnTo:
                        window.location.pathname +
                        window.location.search +
                        window.location.hash,
                    }),
                );
              }}
              aria-current={active ? "page" : undefined}
              className={`${styles.link} ${active ? styles.active : ""}`}
            >
              <Icon
                size={21}
                strokeWidth={active ? 2.2 : 1.8}
                aria-hidden="true"
              />
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function NavigationWithQuery() {
  const pathname = usePathname(),
    query = useSearchParams();
  return (
    <NavigationLinks
      source={pathname + (query.toString() ? "?" + query.toString() : "")}
    />
  );
}
export default function NavigationBar() {
  const pathname = usePathname();
  return (
    <Suspense fallback={<NavigationLinks source={pathname} />}>
      <NavigationWithQuery />
    </Suspense>
  );
}
