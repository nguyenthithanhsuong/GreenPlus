"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { normalizeSearchText } from "./address-types";
import styles from "./SearchableSelect.module.css";

export type SelectOption = {
  value: string;
  label: string;
};

type SearchableSelectProps = {
  label: string;
  placeholder: string;
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  emptyText?: string;
  required?: boolean;
};

export default function SearchableSelect({
  label,
  placeholder,
  options,
  value,
  onChange,
  disabled = false,
  emptyText = "Không tìm thấy kết quả phù hợp.",
  required = false,
}: SearchableSelectProps) {
  const inputId = useId();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const indexedOptions = useMemo(
    () =>
      options.map((opt) => ({
        ...opt,
        norm: normalizeSearchText(opt.label),
      })),
    [options],
  );

  const filtered = useMemo(() => {
    const normQuery = normalizeSearchText(query);
    if (!normQuery) return indexedOptions;
    const tokens = normQuery.split(" ").filter(Boolean);
    return indexedOptions
      .filter((item) => tokens.every((tok) => item.norm.includes(tok)))
      .sort((a, b) => {
        const aStarts = a.norm.startsWith(normQuery) ? 0 : 1;
        const bStarts = b.norm.startsWith(normQuery) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        return a.label.localeCompare(b.label, "vi");
      });
  }, [indexedOptions, query]);

  const safeHighlight =
    filtered.length === 0 ? -1 : Math.min(highlightedIndex, filtered.length - 1);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    if (!open || safeHighlight < 0 || !listRef.current) return;
    const itemEl = listRef.current.children[safeHighlight] as
      | HTMLElement
      | undefined;
    itemEl?.scrollIntoView({ block: "nearest" });
  }, [open, safeHighlight]);

  function selectOption(opt: SelectOption) {
    onChange(opt.value);
    setOpen(false);
    setQuery("");
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (disabled) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setHighlightedIndex(0);
      } else if (filtered.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filtered.length);
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setHighlightedIndex(Math.max(0, filtered.length - 1));
      } else if (filtered.length > 0) {
        setHighlightedIndex(
          (prev) => (prev - 1 + filtered.length) % filtered.length,
        );
      }
      return;
    }
    if (e.key === "Enter" && open) {
      e.preventDefault();
      if (safeHighlight >= 0 && filtered[safeHighlight]) {
        selectOption(filtered[safeHighlight]);
      }
      return;
    }
    if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
      setQuery("");
    }
  }

  const displayValue = open ? query : selectedOption?.label ?? "";

  return (
    <div ref={containerRef} className={styles.field}>
      <label htmlFor={inputId} className={styles.label}>
        {label}
        {required ? <span className={styles.requiredMark}>*</span> : null}
      </label>

      <div
        className={`${styles.inputWrap} ${open ? styles.inputWrapOpen : ""} ${
          disabled ? styles.inputWrapDisabled : ""
        }`}
      >
        <Search size={15} className={styles.searchIcon} aria-hidden="true" />
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          autoComplete="off"
          disabled={disabled}
          value={displayValue}
          placeholder={selectedOption ? selectedOption.label : placeholder}
          className={styles.input}
          onFocus={() => {
            if (disabled) return;
            setOpen(true);
            setQuery("");
            setHighlightedIndex(0);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
            setHighlightedIndex(0);
          }}
          onKeyDown={handleKeyDown}
        />

        {value && !disabled ? (
          <button
            type="button"
            className={styles.iconBtn}
            aria-label={`Xóa lựa chọn ${label}`}
            onClick={() => {
              onChange("");
              setQuery("");
              setOpen(true);
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        ) : null}

        <button
          type="button"
          className={styles.iconBtn}
          disabled={disabled}
          aria-label={open ? `Đóng danh sách ${label}` : `Mở danh sách ${label}`}
          onClick={() => {
            if (disabled) return;
            setOpen((prev) => {
              const next = !prev;
              if (next) {
                setQuery("");
                setHighlightedIndex(0);
              }
              return next;
            });
          }}
        >
          <ChevronDown
            size={16}
            className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {open && !disabled ? (
        <ul
          id={listboxId}
          ref={listRef}
          role="listbox"
          className={styles.dropdown}
        >
          {filtered.length === 0 ? (
            <li className={styles.empty}>{emptyText}</li>
          ) : (
            filtered.map((opt, index) => {
              const isSelected = opt.value === value;
              const isHighlighted = index === safeHighlight;
              return (
                <li
                  key={opt.value}
                  role="option"
                  aria-selected={isSelected}
                  className={`${styles.option} ${
                    isHighlighted ? styles.optionHighlighted : ""
                  } ${isSelected ? styles.optionSelected : ""}`}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectOption(opt);
                  }}
                >
                  <span className={styles.optionLabel}>{opt.label}</span>
                  {isSelected ? (
                    <Check size={15} className={styles.checkIcon} aria-hidden="true" />
                  ) : null}
                </li>
              );
            })
          )}
        </ul>
      ) : null}
    </div>
  );
}
