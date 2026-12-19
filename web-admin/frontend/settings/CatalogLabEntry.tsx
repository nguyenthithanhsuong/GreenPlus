"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function CatalogLabEntry() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function enter() {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/settings/storage-mode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "docker" }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error();
      router.refresh();
    } catch {
      setError("Không thể mở Catalog lab.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      <button type="button" onClick={() => void enter()} disabled={pending}
        className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        {pending ? "Đang kiểm tra kết nối…" : "Mở Catalog lab"}
      </button>
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
  );
}
