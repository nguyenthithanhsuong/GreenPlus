"use client";

import Link from "next/link";
import type React from "react";
import { useEffect, useState } from "react";
import { Apple, Carrot, Check, Leaf, Package, Plus, ShoppingBasket, Sprout } from "lucide-react";
import styles from "../storefront.module.css";

type Product = {
  productId: string;
  name: string;
  imageUrl: string | null;
  categoryName: string | null;
  price: number | null;
  isAvailable: boolean;
  availableQuantity: number;
  canPurchase: boolean;
};

const currency = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });

/** A decorative category illustration, never a substitute product photograph. */
export function StorefrontArt({ name, imageUrl }: { name: string; imageUrl?: string | null }) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const label = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const Icon = /tat ca/.test(label) ? ShoppingBasket : /cu|carot|carrot/.test(label) ? Carrot
    : /trai|qua|apple/.test(label) ? Apple : /nam/.test(label) ? Package
    : /rau|la/.test(label) ? Leaf : Sprout;

  return imageUrl && imageUrl !== failedImage ? (
    // Product image URLs can be supplied by each store; retain native loading.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={imageUrl} alt={name} loading="lazy" className={styles.artImage}
      onError={() => setFailedImage(imageUrl)} />
  ) : <div className={styles.artFallback} aria-hidden="true"><Icon strokeWidth={1.4} /></div>;
}

/** Presentation only: callers own the destination, purchase guards and cart action. */
export default function StorefrontProductCard({ product, href, pending, onAdd, index = 0 }: {
  product: Product;
  href: string;
  pending: boolean;
  onAdd: () => Promise<boolean>;
  index?: number;
}) {
  const [justAdded, setJustAdded] = useState(false);

  useEffect(() => {
    if (!justAdded) return;
    const timer = window.setTimeout(() => setJustAdded(false), 1100);
    return () => window.clearTimeout(timer);
  }, [justAdded]);

  const availability = product.isAvailable
    ? product.canPurchase ? `Còn ${product.availableQuantity}` : `Còn ${product.availableQuantity} · Chưa có giá`
    : "Tạm hết hàng";

  const handleClickAdd = async () => {
    setJustAdded(false);
    const added = await onAdd();
    if (added) setJustAdded(true);
  };

  return (
    <article
      className={styles.productCard}
      style={{ "--i": index } as React.CSSProperties}
    >
      <Link href={href} className={styles.productLink}>
        <div className={styles.productMedia}>
          <StorefrontArt name={product.name} imageUrl={product.imageUrl} />
          {!product.isAvailable && <span className={styles.stockBadge}>Tạm hết</span>}
        </div>
        <div className={styles.productCopy}>
          <p className={styles.productCategory}>{product.categoryName ?? "Nông sản"}</p>
          <h3 className={styles.productName}>{product.name}</h3>
          <p className={styles.availability}>{availability}</p>
        </div>
      </Link>
      <div className={styles.productFooter}>
        <p className={styles.price}>{product.price === null ? "Liên hệ" : currency.format(product.price)}</p>
        <button
          type="button"
          className={`${styles.addButton}${justAdded ? ` ${styles.addButtonAdded}` : ""}`}
          aria-label={`Thêm ${product.name}`}
          title={product.isAvailable && !product.canPurchase ? "Sản phẩm có tồn kho nhưng chưa có giá bán" : undefined}
          disabled={!product.canPurchase || pending}
          onClick={handleClickAdd}
        >
          {justAdded ? <Check size={20} aria-hidden="true" /> : <Plus size={20} aria-hidden="true" />}
        </button>
      </div>
    </article>
  );
}
