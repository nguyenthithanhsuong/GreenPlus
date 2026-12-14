type Props = {
  message: string;
  error?: boolean;
  pending?: boolean;
  onRetry?: () => void;
  className?: string;
};

export default function CustomerReadFeedback({ message, error = false, pending = false, onRetry, className = "" }: Props) {
  return (
    <div role={error ? "alert" : "status"} className={`rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] p-3 ${className}`}>
      <p className={error ? "text-[var(--gp-danger)]" : "text-[var(--gp-muted-text)]"} style={{ fontSize: "var(--gp-customer-type-size-14)" }}>{message}</p>
      {onRetry ? (
        <button type="button" disabled={pending} onClick={onRetry} className="mt-2 min-h-9 text-[var(--gp-accent-text)] underline underline-offset-4 disabled:opacity-50" style={{ fontSize: "var(--gp-customer-type-size-14)", fontWeight: "var(--gp-customer-type-label-weight)" }}>
          {pending ? "Đang thử lại…" : "Thử lại"}
        </button>
      ) : null}
    </div>
  );
}
