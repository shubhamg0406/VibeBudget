const LEGACY_CATEGORY_RENAMES: Record<string, string> = {
  "Canada Transfer": "Canada Investments",
  "India Transfer - Self": "India Transfer Investment",
};

export const normalizeCategoryName = (name: string) => (LEGACY_CATEGORY_RENAMES[name] || name).trim().replace(/\s+/g, " ");
