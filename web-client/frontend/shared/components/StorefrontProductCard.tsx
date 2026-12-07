"use client";

import Link from "next/link";
import type React from "react";
import { useEffect, useState } from "react";
import {
  Apple,
  Award,
  Bean,
  Beef,
  Carrot,
  Check,
  CupSoda,
  Egg,
  Fish,
  Flower2,
  LayoutGrid,
  Leaf,
  Milk,
  Nut,
  Plus,
  ShoppingBasket,
  ShoppingCart,
  Sprout,
  Star,
  Wheat,
  Zap,
} from "lucide-react";
import { splitPhotoCredits } from "../photo-credits";
import styles from "../storefront.module.css";

export type ProductPromotionSummary = {
  discount_type: string;
  discount_value: number;
  scope?: string;
  batch_id?: string | null;
  end_at?: string;
};

/** Mirrors checkout_cart RPC (0017_checkout_approved_promotions.sql): highest active percentage discount. */
export function pickBestCheckoutPromotion<T extends ProductPromotionSummary>(
  promotions: T[],
  primaryBatchId?: string | null,
): T | null {
  let best: T | null = null;
  let bestValue = 0;

  for (const promo of promotions) {
    if (promo.discount_type !== "percentage") continue;
    const value = Number(promo.discount_value);
    if (!Number.isFinite(value) || value <= 0 || value > 100) continue;
    if (
      promo.scope === "batch" &&
      primaryBatchId !== undefined &&
      promo.batch_id !== primaryBatchId
    ) {
      continue;
    }
    if (value > bestValue) {
      bestValue = value;
      best = promo;
    }
  }

  return best;
}

type Product = {
  productId: string;
  name: string;
  unit?: string | null;
  description?: string | null;
  imageUrl: string | null;
  categoryName: string | null;
  certification?: string | null;
  price: number | null;
  isAvailable: boolean;
  availableQuantity: number;
  nearestExpireDate?: string | null;
  canPurchase: boolean;
  ratingAverage?: number | null;
  reviewCount?: number;
};

const numberFormat = new Intl.NumberFormat("vi-VN");

export function formatVnd(price: number | null): string {
  if (price === null || !Number.isFinite(price)) return "Liên hệ";
  return `${numberFormat.format(Math.round(price))}đ`;
}

export function computeDiscountedPrice(
  price: number | null,
  promotion?: ProductPromotionSummary | null,
): number | null {
  if (price === null || !Number.isFinite(price) || price <= 0 || !promotion) {
    return null;
  }
  if (promotion.discount_type !== "percentage") {
    return null;
  }
  const value = Number(promotion.discount_value);
  if (!Number.isFinite(value) || value <= 0 || value > 100) return null;
  const discounted = Math.max(
    0,
    Math.round(price * (1 - value / 100) * 100) / 100,
  );
  return discounted < price ? discounted : null;
}

export function formatPromotionBadge(
  promotion?: ProductPromotionSummary | null,
): string | null {
  if (!promotion) return null;
  const value = Number(promotion.discount_value);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (promotion.discount_type === "percentage") {
    return `-${Math.round(value)}%`;
  }
  if (value >= 1000 && value % 1000 === 0) {
    return `-${value / 1000}k`;
  }
  return `-${numberFormat.format(value)}đ`;
}

function formatFreshnessBadge(isoDate?: string | null): string | null {
  if (!isoDate) return null;
  const target = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  target.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round(
    (target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
  );
  if (diffDays < 0) return null;
  if (diffDays === 0) return "Dùng trong ngày";
  if (diffDays <= 30) return `HSD còn ${diffDays} ngày`;
  return null;
}

/** A decorative category/product icon fallback, never a substitute product photograph. */
export function StorefrontArt({
  name,
  imageUrl,
}: {
  name: string;
  imageUrl?: string | null;
}) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const label = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/đ/g, "d");
  const Icon =
    /tat ca/.test(label)
      ? LayoutGrid
      : /gia vi|rau thom|gung|toi|hanh|sa\b/.test(label)
        ? Flower2
        : /ngu coc|gao|yen mach|bot|banh/.test(label)
          ? Wheat
          : /\bdau\b/.test(label)
            ? Bean
            : /\bhat\b|\bme\b|lac|hanh nhan|oc cho|dieu/.test(label)
              ? Nut
              : /\bnam\b/.test(label)
                ? Sprout
                : /\bcu\b|carot|carrot|khoai/.test(label)
                  ? Carrot
                  : /trai|qua|tao|xoai|cam|chanh|apple/.test(label)
                    ? Apple
                    : /rau|\bla\b|cai/.test(label)
                      ? Leaf
                      : /hai san|\bca\b|tom|muc/.test(label)
                        ? Fish
                        : /thit|\bbo\b|heo|\bga\b/.test(label)
                          ? Beef
                          : /sua|pho mai/.test(label)
                            ? Milk
                            : /trung/.test(label)
                              ? Egg
                              : /do uong|nuoc|tra|ca phe/.test(label)
                                ? CupSoda
                                : ShoppingBasket;

  return imageUrl && imageUrl !== failedImage ? (
    // Product image URLs can be supplied by each store; retain native loading.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={imageUrl}
      alt={name}
      loading="lazy"
      className={styles.artImage}
      onError={() => setFailedImage(imageUrl)}
    />
  ) : (
    <div className={styles.artFallback} aria-hidden="true">
      <Icon strokeWidth={1.4} />
    </div>
  );
}

/** Presentation only: callers own the destination, purchase guards and cart action. */
export default function StorefrontProductCard({
  product,
  href,
  pending,
  onAdd,
  onBuyNow,
  promotion,
  index = 0,
}: {
  product: Product;
  href: string;
  pending: boolean;
  onAdd: () => Promise<boolean>;
  onBuyNow?: () => void;
  promotion?: ProductPromotionSummary | null;
  index?: number;
}) {
  const [justAdded, setJustAdded] = useState(false);

  useEffect(() => {
    if (!justAdded) return;
    const timer = window.setTimeout(() => setJustAdded(false), 1200);
    return () => window.clearTimeout(timer);
  }, [justAdded]);

  const cleanUnit = product.unit?.trim() || null;
  const cleanCert = product.certification?.trim() || null;
  const snippet = splitPhotoCredits(product.description).body;
  const promoBadge = formatPromotionBadge(promotion);
  const discountedPrice = computeDiscountedPrice(product.price, promotion);
  const freshnessText = product.isAvailable
    ? formatFreshnessBadge(product.nearestExpireDate)
    : null;

  const isLowStock =
    product.isAvailable &&
    product.availableQuantity > 0 &&
    product.availableQuantity <= 10;

  const stockLabel = cleanUnit
    ? `Còn ${product.availableQuantity} ${cleanUnit}`
    : `Còn ${product.availableQuantity}`;

  const availability = product.isAvailable
    ? product.canPurchase
      ? stockLabel
      : `${stockLabel} · Chưa có giá`
    : "Tạm hết hàng";

  const hasRating =
    typeof product.ratingAverage === "number" &&
    Number.isFinite(product.ratingAverage) &&
    (product.reviewCount ?? 0) > 0;

  const handleClickAdd = async () => {
    setJustAdded(false);
    const added = await onAdd();
    if (added) setJustAdded(true);
  };

  return (
    <article
      className={`${styles.productCard}${!product.isAvailable ? ` ${styles.productCardSoldOut}` : ""}`}
      style={{ "--i": index } as React.CSSProperties}
    >
      <Link href={href} className={styles.productLink}>
        <div className={styles.productMedia}>
          <StorefrontArt name={product.name} imageUrl={product.imageUrl} />
          <div className={styles.mediaBadges}>
            <span className={styles.categoryPill}>
              {product.categoryName ?? "Nông sản"}
            </span>
            {!product.isAvailable ? (
              <span className={styles.stockBadge}>Tạm hết</span>
            ) : promoBadge ? (
              <span className={styles.promoBadge}>{promoBadge}</span>
            ) : isLowStock ? (
              <span className={styles.lowStockBadge}>
                Sắp hết · {product.availableQuantity}
              </span>
            ) : null}
          </div>

          {cleanCert || hasRating ? (
            <div className={styles.mediaBottomBadges}>
              {cleanCert ? (
                <span className={styles.mediaCertPill}>
                  <Award size={11} aria-hidden="true" />
                  <span>{cleanCert}</span>
                </span>
              ) : null}
              {hasRating ? (
                <span className={styles.mediaRatingPill}>
                  <Star
                    size={11}
                    className={styles.ratingStar}
                    aria-hidden="true"
                  />
                  <span>{product.ratingAverage?.toFixed(1)}</span>
                  <span className={styles.ratingCount}>
                    ({product.reviewCount})
                  </span>
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className={styles.productCopy}>
          <div className={styles.titleRow}>
            <h3 className={styles.productName}>{product.name}</h3>
            {cleanUnit ? (
              <span className={styles.unitPill}>{cleanUnit}</span>
            ) : null}
          </div>

          {snippet ? (
            <p className={styles.productSnippet}>{snippet}</p>
          ) : null}

          <div className={styles.availabilityRow}>
            <p className={styles.availability}>
              <span
                aria-hidden="true"
                className={`${styles.stockDot}${
                  !product.isAvailable
                    ? ` ${styles.stockDotOff}`
                    : isLowStock
                      ? ` ${styles.stockDotLow}`
                      : ""
                }`}
              />
              <span>{availability}</span>
            </p>
            {freshnessText ? (
              <span className={styles.freshnessBadge}>{freshnessText}</span>
            ) : null}
          </div>
        </div>
      </Link>

      <div className={styles.productFooter}>
        <div className={styles.priceGroup}>
          <p className={styles.priceLine}>
            <span className={styles.price}>
              {formatVnd(discountedPrice ?? product.price)}
            </span>
            {cleanUnit && product.price !== null ? (
              <span className={styles.unitSuffix}>/ {cleanUnit}</span>
            ) : null}
          </p>
          {discountedPrice !== null && product.price !== null ? (
            <span className={styles.originalPrice}>
              {formatVnd(product.price)}
            </span>
          ) : null}
        </div>

        {onBuyNow && product.canPurchase ? (
          <div className={styles.cardActionRow}>
            <button
              type="button"
              className={`${styles.cartIconBtn}${justAdded ? ` ${styles.cartIconBtnAdded}` : ""}`}
              aria-label={`Thêm ${product.name} vào giỏ hàng`}
              title="Thêm vào giỏ hàng"
              disabled={pending}
              onClick={handleClickAdd}
            >
              {justAdded ? (
                <Check size={17} strokeWidth={2.6} aria-hidden="true" />
              ) : (
                <ShoppingCart size={17} strokeWidth={2.2} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              className={styles.buyNowBtn}
              aria-label={`Mua ngay ${product.name}`}
              disabled={pending}
              onClick={onBuyNow}
            >
              <Zap
                size={14}
                strokeWidth={2.4}
                className={styles.buyNowIcon}
                aria-hidden="true"
              />
              <span>Mua ngay</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            className={`${styles.addButton}${justAdded ? ` ${styles.addButtonAdded}` : ""}`}
            aria-label={`Thêm ${product.name}`}
            title={
              product.isAvailable && !product.canPurchase
                ? "Sản phẩm có tồn kho nhưng chưa có giá bán"
                : undefined
            }
            disabled={!product.canPurchase || pending}
            onClick={handleClickAdd}
          >
            {justAdded ? (
              <>
                <Check size={16} strokeWidth={2.5} aria-hidden="true" />
                <span>Đã thêm</span>
              </>
            ) : !product.isAvailable ? (
              <span>Tạm hết hàng</span>
            ) : !product.canPurchase ? (
              <span>Chưa mở bán</span>
            ) : (
              <>
                <Plus size={16} strokeWidth={2.5} aria-hidden="true" />
                <span className={styles.addLabelLong}>Thêm vào giỏ</span>
                <span className={styles.addLabelShort}>Thêm</span>
              </>
            )}
          </button>
        )}
      </div>
    </article>
  );
}
