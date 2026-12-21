import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import styles from "../customer-shell.module.css";

/** Page-specific heading beneath the shared Customer header. */
export default function StorefrontPageHeader({
  title,
  backHref,
  onBack,
  backLabel,
  description,
  action,
}: {
  title: string;
  backHref?: string;
  onBack?: () => void;
  backLabel?: string;
  description?: string;
  action?: ReactNode;
}) {
  const resolvedBackLabel = backLabel ?? "Quay lại";

  return (
    <header className={styles.pageHeading}>
      <div className={styles.headingInner}>
        <div className={styles.headingLeft}>
          {backHref ? (
            <Link
              href={backHref}
              className={styles.pageAction}
              aria-label={resolvedBackLabel}
            >
              <ChevronLeft size={19} strokeWidth={2.2} aria-hidden="true" />
            </Link>
          ) : onBack ? (
            <button
              type="button"
              onClick={onBack}
              className={styles.pageAction}
              aria-label={resolvedBackLabel}
            >
              <ChevronLeft size={19} strokeWidth={2.2} aria-hidden="true" />
            </button>
          ) : null}

          <div className={styles.headingText}>
            <h1>{title}</h1>
            {description ? <p>{description}</p> : null}
          </div>
        </div>

        {action ? <div className={styles.headingAction}>{action}</div> : null}
      </div>
    </header>
  );
}
