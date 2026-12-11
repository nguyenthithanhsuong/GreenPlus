"use client";

import Link from "next/link";
import Image from "next/image";
import { useId, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BrainCircuit,
  CircleUserRound,
  CircleHelp,
  ClipboardList,
  MessageCircleMore,
  MessageSquareText,
  ScanLine,
  UserRound,
} from "lucide-react";
import NavigationBar from "../dashboard/NavigationBar";
import styles from "./ShipperShell.module.css";

/** Icons are resolved inside this Client Component, so server pages only pass strings. */
const headingIcons = {
  help: CircleHelp,
  message: MessageCircleMore,
  ai: BrainCircuit,
  support: MessageSquareText,
  orders: ClipboardList,
  profile: UserRound,
  scan: ScanLine,
} as const;

/** Shared GreenPlus appearance; navigation and content remain Shipper-specific. */
export default function ShipperShell({
  title,
  description,
  summary,
  icon,
  action,
  children,
}: {
  title: string;
  description: string;
  summary?: ReactNode;
  /** Serializable identifier so server pages never pass component functions across RSC. */
  icon: keyof typeof headingIcons;
  action?: ReactNode;
  children: ReactNode;
}) {
  const HeaderIcon = headingIcons[icon];
  const contentId = useId();
  const pathname = usePathname();
  const router = useRouter();
  return (
    <div className={styles.shell} data-gp-shipper-shell>
      <a href={`#${contentId}`} className={styles.skipLink}>
        Đến nội dung chính
      </a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link
            href="/"
            className={styles.brand}
            aria-label="GreenPlus Shipper - Đơn giao"
          >
            <Image
              src="/greenplus.ico"
              alt=""
              width={30}
              height={30}
              className={styles.logo}
              unoptimized
            />
            <span>
              <strong>GreenPlus</strong>
              <small>SHIPPER</small>
            </span>
          </Link>
          <div className={styles.tools}>
            {pathname !== "/help" && (
              <Link
                href={"/help?" + new URLSearchParams({ returnTo: pathname })}
                prefetch={false}
                onClick={(event) => {
                  if (
                    event.ctrlKey ||
                    event.metaKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return;
                  event.preventDefault();
                  router.push(
                    "/help?" +
                      new URLSearchParams({
                        returnTo:
                          window.location.pathname +
                          window.location.search +
                          window.location.hash,
                      }),
                  );
                }}
                className={styles.toolLink}
                aria-label="Trợ giúp"
                aria-current={pathname === "/help" ? "page" : undefined}
              >
                <CircleHelp size={20} aria-hidden="true" />
              </Link>
            )}
            {pathname !== "/profile" && (
              <Link
                href="/profile"
                className={styles.toolLink}
                aria-label="Hồ sơ cá nhân"
                aria-current={pathname === "/profile" ? "page" : undefined}
              >
                <CircleUserRound size={20} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      </header>
      <div className={styles.workspace}>
        <nav className={styles.navigation} aria-label="Điều hướng chính">
          <NavigationBar />
        </nav>
        <main id={contentId} tabIndex={-1} className={styles.content}>
          <div className={styles.pageHeading}>
            <div className={styles.headingMain}>
              <span className={styles.headingIcon} aria-hidden="true">
                <HeaderIcon size={20} />
              </span>
              <div className={styles.headingText}>
                <h1>{title}</h1>
                {summary ? <div className={styles.headingSummary}>{summary}</div> : <p>{description}</p>}
              </div>
            </div>
            {action && <div className={styles.pageAction}>{action}</div>}
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
