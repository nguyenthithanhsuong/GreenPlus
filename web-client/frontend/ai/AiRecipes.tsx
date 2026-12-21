"use client";

import { useState } from "react";
import Link from "next/link";
import { ChefHat, Loader2, ShoppingBasket, Sparkles } from "lucide-react";
import NavigationBar from "../dashboard/components/NavigationBar";
import StorefrontPageHeader from "../shared/components/StorefrontPageHeader";
import { selectedStoreId } from "@/lib/stores/store-selection";
import AiRecipeIngredients from "./AiRecipeIngredients";
import styles from "./AiRecipes.module.css";

type Recipe = {
  name: string;
  ingredients: string[];
  missing_ingredients: string[];
  steps: string[];
  match_ratio: number;
  servings: number;
};

export default function AiRecipes({
  initialIngredient = "",
}: {
  initialIngredient?: string;
}) {
  const [text, setText] = useState(initialIngredient);
  const [fromCart, setFromCart] = useState(false);
  const [servings, setServings] = useState(2);
  const [data, setData] = useState<Recipe[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const suggest = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/ai/recipes", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId: selectedStoreId() || undefined,
          ingredients: text
            .split(/[,;\n]/)
            .map((x) => x.trim())
            .filter(Boolean),
          useCart: fromCart,
          servings,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error ?? "Không tải được gợi ý thực đơn.");
      }
      setData(result.recipes ?? []);
      setSearched(true);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Trợ lý thực đơn hiện chưa sẵn sàng.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <StorefrontPageHeader
          title="Gợi ý thực đơn"
          description="Đề xuất món ngon từ nguyên liệu sẵn có và tìm mua nhanh nguyên liệu còn thiếu."
          backHref="/dashboard"
          backLabel="Quay lại Trang chủ"
        />

        <main className={styles.main}>
          <div className={styles.layout}>
            <form
              className={`${styles.card} ${styles.sidebar}`}
              onSubmit={(e) => void suggest(e)}
            >
              <h2 className={styles.cardTitle}>Nguyên liệu của bạn</h2>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="recipe-ingredients">
                  Nguyên liệu hiện có
                </label>
                <textarea
                  id="recipe-ingredients"
                  className={styles.textarea}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  rows={4}
                  maxLength={800}
                  placeholder="Ví dụ: Cà chua, trứng, rau cải, bơ, ức gà..."
                />
              </div>

              <div className={styles.controlsRow}>
                <label className={styles.checkboxRow}>
                  <input
                    type="checkbox"
                    checked={fromCart}
                    onChange={(e) => setFromCart(e.target.checked)}
                  />
                  <span>Lấy thêm nguyên liệu từ giỏ hàng</span>
                </label>

                <div className={styles.servingsRow}>
                  <label className={styles.servingsLabel} htmlFor="recipe-servings">
                    Số khẩu phần
                  </label>
                  <input
                    id="recipe-servings"
                    type="number"
                    min={1}
                    max={12}
                    value={servings}
                    onChange={(e) =>
                      setServings(Math.max(1, Math.min(12, Number(e.target.value) || 1)))
                    }
                    className={styles.servingsInput}
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className={styles.submitBtn}
              >
                {loading ? (
                  <>
                    <Loader2 size={17} className={styles.spin} aria-hidden="true" />
                    <span>Đang gợi ý món ăn...</span>
                  </>
                ) : (
                  <>
                    <Sparkles size={17} aria-hidden="true" />
                    <span>Đề xuất món ăn</span>
                  </>
                )}
              </button>

              {error ? (
                <p role="alert" className={styles.errorAlert}>
                  {error}
                </p>
              ) : null}
            </form>

            <section aria-label="Danh sách món ăn gợi ý">
              {data.length > 0 ? (
                <div className={styles.resultsList}>
                  {data.map((r, index) => (
                    <article key={index} className={styles.recipeCard}>
                      <div className={styles.recipeTop}>
                        <h2 className={styles.recipeName}>{r.name}</h2>
                        <div className={styles.badgeGroup}>
                          <span className={styles.matchBadge}>
                            Phù hợp {Math.round(r.match_ratio * 100)}%
                          </span>
                          <span className={styles.servingsBadge}>
                            {r.servings} khẩu phần
                          </span>
                        </div>
                      </div>

                      <div className={styles.infoBlock}>
                        <span className={styles.blockLabel}>Nguyên liệu</span>
                        <span>{r.ingredients.join(", ")}</span>
                      </div>

                      <div className={styles.infoBlock}>
                        <span className={styles.blockLabel}>Còn thiếu</span>
                        <span>
                          {r.missing_ingredients.length > 0
                            ? r.missing_ingredients.join(", ")
                            : "Đủ nguyên liệu"}
                        </span>
                      </div>

                      <div className={styles.infoBlock}>
                        <span className={styles.blockLabel}>Cách thực hiện</span>
                        <ol className={styles.stepsList}>
                          {r.steps.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ol>
                      </div>

                      <AiRecipeIngredients ingredients={r.missing_ingredients} />

                      <Link href="/cart" className={styles.cartLink}>
                        <ShoppingBasket size={15} aria-hidden="true" />
                        <span>Xem giỏ hàng</span>
                      </Link>
                    </article>
                  ))}
                </div>
              ) : (
                <div className={styles.emptyState}>
                  <span className={styles.emptyIcon} aria-hidden="true">
                    <ChefHat size={26} />
                  </span>
                  <h2 className={styles.emptyTitle}>
                    {searched
                      ? "Chưa tìm thấy món phù hợp"
                      : "Bữa ngon từ nguyên liệu sẵn có"}
                  </h2>
                  <p className={styles.emptyDesc}>
                    {searched
                      ? "Thử nhập thêm hoặc thay đổi vài nguyên liệu khác, hoặc bật tùy chọn lấy thêm nguyên liệu từ giỏ hàng."
                      : "Nhập các nguyên liệu bạn đang có ở nhà hoặc chọn lấy từ giỏ hàng rồi nhấn \"Đề xuất món ăn\" để nhận công thức chi tiết."}
                  </p>
                </div>
              )}
            </section>
          </div>
        </main>

        <NavigationBar />
      </div>
    </div>
  );
}
