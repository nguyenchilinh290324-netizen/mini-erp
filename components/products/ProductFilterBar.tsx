"use client";

import React from "react";
import { INDUSTRY_CATEGORIES } from "@/lib/categories";

export interface ProductItem {
  id: number | string;
  sku: string;
  name: string;
  category_code?: string;
  sku_prefix?: string;
  category?: string;
  unit: string;
  cost_price: number;
  sell_price: number;
  stock: number;
  supplier_name?: string;
  images?: string[];
  image_url?: string;
}

interface ProductFilterBarProps {
  products: ProductItem[];
  selectedPrefix: string; // "ALL" hoặc "EL" | "TS" | ...
  onSelectPrefix: (prefix: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  showSupplier: boolean;
  onToggleSupplier: () => void;
  onOpenAddModal: () => void;
}

export default function ProductFilterBar({
  products,
  selectedPrefix,
  onSelectPrefix,
  searchQuery,
  onSearchChange,
  showSupplier,
  onToggleSupplier,
  onOpenAddModal,
}: ProductFilterBarProps) {
  // Đếm số lượng sản phẩm từng nhóm
  const countByPrefix = React.useMemo(() => {
    const map: Record<string, number> = { ALL: products.length };
    for (const cat of INDUSTRY_CATEGORIES) map[cat.skuPrefix] = 0;

    for (const p of products) {
      const prefix =
        p.sku_prefix?.toUpperCase() ||
        (p.sku.startsWith("JMT-") ? p.sku.split("-")[1] : p.sku.split("-")[0])?.toUpperCase();
      if (prefix && map[prefix] !== undefined) {
        map[prefix] += 1;
      }
    }
    return map;
  }, [products]);

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      {/* Hàng 1: Tìm kiếm + Nút ẩn/hiện NCC + Thêm mới */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="relative flex-1">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Tìm theo mã SKU (VD: JMT-EL...), tên vật tư, quy cách hoặc nhà cung cấp..."
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-700"
            >
              Xoá
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleSupplier}
            className={`rounded-lg border px-3 py-2 text-xs font-medium transition ${
              showSupplier
                ? "border-blue-200 bg-blue-50 text-blue-700"
                : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {showSupplier ? "Đang hiện NCC" : "Đang ẩn NCC"}
          </button>

          <button
            type="button"
            onClick={onOpenAddModal}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            + Thêm sản phẩm
          </button>
        </div>
      </div>

      {/* Hàng 2: Tabs lọc nhanh 10 nhóm ngành */}
      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <button
          type="button"
          onClick={() => onSelectPrefix("ALL")}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
            selectedPrefix === "ALL"
              ? "border-slate-900 bg-slate-900 text-white"
              : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
          }`}
        >
          <span>Tất cả</span>
          <span className="rounded-full bg-white/20 px-1.5 py-0.2 text-[11px]">
            {countByPrefix.ALL}
          </span>
        </button>

        {INDUSTRY_CATEGORIES.map((cat) => {
          const active = selectedPrefix === cat.skuPrefix;
          return (
            <button
              key={cat.code}
              type="button"
              onClick={() => onSelectPrefix(cat.skuPrefix)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                active
                  ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              <span
                className={`rounded px-1 text-[10px] font-bold ${
                  active ? "bg-white text-blue-700" : cat.badgeColor
                }`}
              >
                {cat.skuPrefix}
              </span>
              <span>
                {cat.code}.{cat.name}
              </span>
              <span
                className={`text-[11px] ${
                  active ? "text-blue-100" : "text-slate-400"
                }`}
              >
                ({countByPrefix[cat.skuPrefix] || 0})
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}