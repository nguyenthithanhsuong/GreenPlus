"use client";

import { storeFetch } from "@/lib/stores/store-fetch";
import { STORE_CHANGE_EVENT } from "@/lib/stores/store-selection";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpDown, LayoutGrid, Search } from "lucide-react";
import CustomerHeader from "../../shared/components/CustomerHeader";
import { StorefrontArt } from "../../shared/components/StorefrontProductCard";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import ui from "../../shared/storefront.module.css";
import catalog from "../../shared/catalog.module.css";

type CategoryItem = {
  categoryId: string;
  name: string;
  imageUrl: string | null;
};

type CategoriesResponse = {
  total: number;
  items: CategoryItem[];
};

type CategorySort = "name_asc" | "name_desc";

const Category = () => {
  const [searchValue, setSearchValue] = useState("");
  const [sortValue, setSortValue] = useState<CategorySort>("name_asc");
  const [storeRevision, setStoreRevision] = useState(0);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [brokenImageIds, setBrokenImageIds] = useState<Record<string, boolean>>(
    {},
  );

  useEffect(() => {
    const refresh = () => setStoreRevision((current) => current + 1);
    window.addEventListener(STORE_CHANGE_EVENT, refresh);
    return () => window.removeEventListener(STORE_CHANGE_EVENT, refresh);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    const loadCategories = async () => {
      setLoading(true);
      setError(null);

      try {
        const response = await storeFetch(`/api/categories?sort=${sortValue}`, {
          signal: controller.signal,
        });
        const data = (await response.json()) as
          CategoriesResponse | { error?: string };

        if (!response.ok) {
          const message =
            typeof data === "object" && data && "error" in data
              ? String(data.error ?? "")
              : "";
          throw new Error(message || "Không thể tải danh mục.");
        }

        setCategories((data as CategoriesResponse).items ?? []);
      } catch (requestError) {
        if ((requestError as Error).name === "AbortError") return;

        setCategories([]);
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Không thể tải danh mục.",
        );
      } finally {
        setLoading(false);
      }
    };

    void loadCategories();
    return () => controller.abort();
  }, [sortValue, storeRevision]);

  const handleCycleSort = () => {
    setSortValue((current) =>
      current === "name_asc" ? "name_desc" : "name_asc",
    );
  };

  const sortLabel = useMemo(() => {
    return sortValue === "name_asc" ? "A-Z" : "Z-A";
  }, [sortValue]);

  const filteredCategories = useMemo(() => {
    const allCategory: CategoryItem = {
      categoryId: "all",
      name: "Tất cả",
      imageUrl: null,
    };

    const keyword = searchValue.trim().toLowerCase();
    if (!keyword) {
      return [allCategory, ...categories];
    }

    return [
      allCategory,
      ...categories.filter((category) =>
        category.name.toLowerCase().includes(keyword),
      ),
    ];
  }, [categories, searchValue]);

  return (
    <div className={`${ui.page} ${catalog.page}`} data-gp-storefront-catalog>
      <div className={`${ui.shell} ${catalog.shell}`}>
        <CustomerHeader
          search={
            <section className={ui.searchRow} aria-label="Tìm danh mục">
              <div className={ui.searchBox}>
                <Search size={20} aria-hidden="true" />
                <input
                  type="text"
                  value={searchValue}
                  onChange={(event) => setSearchValue(event.target.value)}
                  placeholder="Tìm kiếm danh mục..."
                  aria-label="Tìm kiếm danh mục"
                />
              </div>
            </section>
          }
        />

        <StorefrontPageHeader
          title="Danh mục"
          description="Tìm nguyên liệu cho bữa ăn của bạn tại cửa hàng đang chọn."
          backHref="/dashboard"
          backLabel="Quay lại Trang chủ"
        />

        <main className={`${ui.main} ${catalog.main}`}>
          <section>
            <div className={`${ui.sectionHeader} ${catalog.results}`}>
              <h2>Tất cả danh mục</h2>
              <div className={catalog.resultsActions}>
                {!loading && !error && (
                  <span className={catalog.count}>
                    {Math.max(0, filteredCategories.length - 1)} danh mục
                  </span>
                )}
                <button
                  type="button"
                  className={`${ui.sortButton} ${catalog.sortButton}`}
                  onClick={handleCycleSort}
                  aria-label={`Đổi kiểu sắp xếp: ${sortLabel}`}
                >
                  <span>{sortLabel}</span>
                  <ArrowUpDown size={16} aria-hidden="true" />
                </button>
              </div>
            </div>

            {loading && (
              <div
                className={`${ui.categoryGrid} ${catalog.categories}`}
                aria-busy="true"
                aria-label="Đang tải danh mục"
              >
                {Array.from({ length: 8 }).map((_, idx) => (
                  <div
                    key={idx}
                    className={`${ui.skeletonCategory} ${ui.shimmer}`}
                  />
                ))}
              </div>
            )}
            {!loading && error && (
              <p
                className={`${ui.state} ${catalog.state} ${ui.error}`}
                role="alert"
              >
                {error}
              </p>
            )}
            {!loading && !error && filteredCategories.length === 0 && (
              <p className={ui.state}>Không có danh mục phù hợp.</p>
            )}

            {!loading && !error && filteredCategories.length > 0 && (
              <div className={`${ui.categoryGrid} ${catalog.categories}`}>
                {filteredCategories.map((category, idx) => {
                  const hasImage =
                    Boolean(category.imageUrl) &&
                    !brokenImageIds[category.categoryId];
                  const categoryHref = `/category-products/${category.categoryId}?name=${encodeURIComponent(category.name)}&backTo=${encodeURIComponent("/category")}`;

                  return (
                    <Link
                      key={category.categoryId}
                      href={categoryHref}
                      className={ui.categoryLink}
                      aria-label={category.name}
                    >
                      <article
                        className={`${ui.categoryCard} ${catalog.categoryCard}${category.categoryId === "all" ? ` ${catalog.allCategory}` : ""}`}
                        style={{ "--i": idx } as React.CSSProperties}
                      >
                        <div
                          className={`${ui.categoryMedia} ${catalog.categoryMedia}${category.categoryId === "all" ? ` ${catalog.allCategoryMedia}` : ""}`}
                        >
                          {category.categoryId === "all" ? (
                            <LayoutGrid size={26} aria-hidden="true" />
                          ) : hasImage ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={category.imageUrl ?? ""}
                              alt={category.name}
                              className={ui.artImage}
                              onError={() =>
                                setBrokenImageIds((previous) => ({
                                  ...previous,
                                  [category.categoryId]: true,
                                }))
                              }
                            />
                          ) : (
                            <StorefrontArt name={category.name} />
                          )}
                        </div>
                        <span
                          className={`${ui.categoryName} ${catalog.categoryName}`}
                        >
                          {category.name}
                        </span>
                      </article>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  );
};

export default Category;
