export interface IndustryCategory {
  code: string;
  name: string;
  skuPrefix: "EL" | "TS" | "AT" | "AW" | "MO" | "PW" | "TT" | "EC" | "IC" | "OP";
  defaultUnit: string;
  badgeColor: string;
  isCustomOrder?: boolean;
}

export const INDUSTRY_CATEGORIES: IndustryCategory[] = [
  { code: "01", name: "Điện công nghiệp", skuPrefix: "EL", defaultUnit: "Cái", badgeColor: "bg-amber-100 text-amber-800 border-amber-200" },
  { code: "02", name: "Công cụ và thiết bị", skuPrefix: "TS", defaultUnit: "Bộ", badgeColor: "bg-slate-100 text-slate-800 border-slate-200" },
  { code: "03", name: "Tự động hoá", skuPrefix: "AT", defaultUnit: "Bộ", badgeColor: "bg-blue-100 text-blue-800 border-blue-200" },
  { code: "04", name: "Khí nén và thuỷ lực", skuPrefix: "AW", defaultUnit: "Cái", badgeColor: "bg-cyan-100 text-cyan-800 border-cyan-200" },
  { code: "05", name: "Vật tư tiêu hao", skuPrefix: "MO", defaultUnit: "Cuộn", badgeColor: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  { code: "06", name: "Bảo hộ lao động", skuPrefix: "PW", defaultUnit: "Đôi", badgeColor: "bg-orange-100 text-orange-800 border-orange-200" },
  { code: "07", name: "Dụng cụ và thiết bị thử nghiệm", skuPrefix: "TT", defaultUnit: "Cái", badgeColor: "bg-purple-100 text-purple-800 border-purple-200" },
  { code: "08", name: "Linh kiện điện tử và công nghiệp", skuPrefix: "EC", defaultUnit: "Cái", badgeColor: "bg-indigo-100 text-indigo-800 border-indigo-200" },
  { code: "09", name: "Hoá chất công nghiệp và bôi trơn", skuPrefix: "IC", defaultUnit: "Chai", badgeColor: "bg-rose-100 text-rose-800 border-rose-200" },
  { code: "10", name: "Theo đơn đặt hàng", skuPrefix: "OP", defaultUnit: "Đơn", badgeColor: "bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200", isCustomOrder: true },
];

export function getCategoryByCodeOrPrefix(value?: string | null): IndustryCategory | undefined {
  if (!value) return undefined;
  const clean = value.trim().toUpperCase();
  return INDUSTRY_CATEGORIES.find(
    (c) => c.code === clean || c.skuPrefix === clean || c.name.toUpperCase() === clean
  );
}

export function extractPrefixFromSku(sku: string): IndustryCategory | undefined {
  const parts = sku.trim().toUpperCase().split("-");
  // Hỗ trợ cả JMT-EL-XXX-001 và EL-XXX-001
  const candidate = parts[0] === "JMT" ? parts[1] : parts[0];
  return INDUSTRY_CATEGORIES.find((c) => c.skuPrefix === candidate);
}

export function isSkuMatchingCategory(sku: string, skuPrefix: string): boolean {
  const cleanSku = sku.trim().toUpperCase();
  const cleanPrefix = skuPrefix.trim().toUpperCase();
  return (
    cleanSku.startsWith(`JMT-${cleanPrefix}-`) ||
    cleanSku.startsWith(`${cleanPrefix}-`)
  );
}

export function generateNextSkuForPrefix(
  skuPrefix: string,
  existingSkus: string[],
  specCode = "GEN"
): string {
  const prefix = skuPrefix.toUpperCase();
  const cleanSpec = specCode.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "GEN";
  const pattern = new RegExp(`^(?:JMT-)?${prefix}-(?:[A-Z0-9]+-)?(\\d+)$`, "i");

  let maxSeq = 0;
  for (const s of existingSkus) {
    const match = s.trim().match(pattern);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxSeq) maxSeq = num;
    }
  }

  return `JMT-${prefix}-${cleanSpec}-${String(maxSeq + 1).padStart(3, "0")}`;
}