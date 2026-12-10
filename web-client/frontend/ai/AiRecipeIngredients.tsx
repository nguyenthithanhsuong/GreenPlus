"use client";

import { useState } from "react";
import { Search, ShoppingCart } from "lucide-react";
import { selectedStoreId } from "@/lib/stores/store-selection";
import { notifyCustomerCommerceChanged } from "@/lib/commerce/commerce-events";

type Product = {
  productId: string;
  name: string;
  price: number | null;
  canPurchase: boolean;
};

function formatPrice(price: number | null): string {
  if (price === null || !Number.isFinite(price)) return "Chưa có giá";
  return `${new Intl.NumberFormat("vi-VN").format(price)}đ`;
}

export default function AiRecipeIngredients({
  ingredients,
}: {
  ingredients: string[];
}) {
  const [results, setResults] = useState<Record<string, Product[]>>({});
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");

  if (!ingredients.length) {
    return null;
  }

  const lookup = async (name: string) => {
    const store = selectedStoreId();
    if (!store) {
      setMessage("Vui lòng chọn cửa hàng trước khi tìm nguyên liệu.");
      return;
    }
    setBusy(name);
    setMessage("");
    try {
      const response = await fetch(
        `/api/products?storeId=${encodeURIComponent(store)}&keyword=${encodeURIComponent(name)}&limit=8`,
        { cache: "no-store" },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Không tìm được sản phẩm.");
      setResults((prev) => ({
        ...prev,
        [name]: (data.items ?? []).filter((item: Product) => item.canPurchase),
      }));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Không tìm được sản phẩm.");
    } finally {
      setBusy("");
    }
  };

  const add = async (product: Product) => {
    const store = selectedStoreId();
    if (!store) {
      setMessage("Vui lòng chọn cửa hàng trước.");
      return;
    }
    setBusy(product.productId);
    setMessage("");
    try {
      const response = await fetch("/api/cart", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId: store,
          productId: product.productId,
          quantity: 1,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Không thể thêm vào giỏ.");
      notifyCustomerCommerceChanged();
      setMessage(`Đã thêm ${product.name} vào giỏ hàng.`);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Không thể thêm vào giỏ.");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-2.5 border-t border-[var(--gp-outline)] pt-3">
      <p className="text-xs font-bold uppercase tracking-wide text-[var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-size-12)", fontWeight: "var(--gp-customer-type-label-weight)" }}>
        Mua nhanh nguyên liệu còn thiếu
      </p>
      {message ? (
        <p
          role="status"
          className="rounded-xl border border-[var(--gp-accent-ring)] bg-[var(--gp-accent-soft)] px-3 py-2 text-xs font-semibold text-[var(--gp-accent-text)]" style={{ fontSize: "var(--gp-customer-type-size-12)", fontWeight: "var(--gp-customer-type-label-weight)" }}
        >
          {message}
        </p>
      ) : null}
      <div className="space-y-2">
        {ingredients.map((name, index) => (
          <div
            key={`${name}-${index}`}
            className="rounded-xl border border-[var(--gp-outline)] bg-[var(--gp-surface-muted)] p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[var(--gp-on-surface)]" style={{ fontSize: "var(--gp-customer-type-size-14)", fontWeight: "var(--gp-customer-type-label-weight)" }}>
                {name}
              </span>
              <button
                type="button"
                disabled={Boolean(busy)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gp-outline)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs font-bold text-[var(--gp-accent-text)] transition hover:border-[var(--gp-accent-ring)] disabled:opacity-50"
                onClick={() => void lookup(name)} style={{ fontSize: "var(--gp-customer-type-size-12)", fontWeight: "var(--gp-customer-type-button-weight)" }}
              >
                <Search size={13} aria-hidden="true" />
                <span>{busy === name ? "Đang tìm..." : "Tìm sản phẩm"}</span>
              </button>
            </div>
            {results[name] && !results[name].length ? (
              <p className="mt-2 text-xs text-[var(--gp-muted-text)]" style={{ fontSize: "var(--gp-customer-type-size-12)" }}>
                Chưa tìm thấy mặt hàng đang bán cho nguyên liệu này.
              </p>
            ) : null}
            {results[name]?.map((product) => (
              <div
                key={product.productId}
                className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--gp-outline)] pt-2.5 text-sm" style={{ fontSize: "var(--gp-customer-type-size-14)" }}
              >
                <span className="min-w-0 text-[var(--gp-on-surface)]">
                  <span className="font-medium" style={{ fontWeight: "var(--gp-customer-type-weight-500)" }}>{product.name}</span>
                  <span className="ml-1.5 font-bold text-[var(--gp-accent-text)]" style={{ fontWeight: "var(--gp-customer-type-weight-700)" }}>
                    {formatPrice(product.price)}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--gp-primary)] px-3 py-1.5 text-xs font-bold text-[var(--gp-on-primary)] transition hover:brightness-105 disabled:opacity-50"
                  onClick={() => void add(product)} style={{ fontSize: "var(--gp-customer-type-size-12)", fontWeight: "var(--gp-customer-type-button-weight)" }}
                >
                  <ShoppingCart size={13} aria-hidden="true" />
                  <span>Thêm</span>
                </button>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
