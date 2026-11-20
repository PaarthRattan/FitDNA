/**
 * Retail size labels. Shops spell the same size many ways ("XLarge", "X-Large",
 * "Extra Large", "XL"); stored and compared in one form. Pure.
 */

/** A size a shop sells, and whether it's in stock at the moment the page was read. */
export interface RetailSize {
  label: string;
  inStock: boolean;
}

const LABEL_MAX = 40;

const LETTER_SIZES: Record<string, string> = {
  XXS: "XXS",
  XXSMALL: "XXS",
  "2XS": "XXS",
  XS: "XS",
  XSMALL: "XS",
  EXTRASMALL: "XS",
  S: "S",
  SMALL: "S",
  M: "M",
  MEDIUM: "M",
  L: "L",
  LARGE: "L",
  XL: "XL",
  XLARGE: "XL",
  EXTRALARGE: "XL",
  XXL: "XXL",
  XXLARGE: "XXL",
  "2XL": "XXL",
  "2XLARGE": "XXL",
  XXXL: "XXXL",
  XXXLARGE: "XXXL",
  "3XL": "XXXL",
  "3XLARGE": "XXXL",
};

/** "X-Large" → "XL". Anything that isn't a letter size (e.g. "48", "IT 50") is kept as written, tidied. */
export function normaliseSizeLabel(raw: string): string | null {
  const tidy = raw.replace(/\s+/g, " ").trim();
  if (!tidy) return null;
  const key = tidy.toUpperCase().replace(/[\s.-]/g, "");
  return LETTER_SIZES[key] ?? tidy.slice(0, LABEL_MAX);
}

export function sameSize(a: string, b: string): boolean {
  return normaliseSizeLabel(a) === normaliseSizeLabel(b);
}

const LETTER_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"];

/** Letter sizes smallest first (shops list variants in any order); other sizes keep their order, after them. */
export function sortSizes(sizes: RetailSize[]): RetailSize[] {
  const rank = (s: RetailSize) => {
    const i = LETTER_ORDER.indexOf(s.label);
    return i === -1 ? LETTER_ORDER.length : i;
  };
  return sizes.map((s, i) => ({ s, i })).sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i).map(({ s }) => s);
}

/** Sizes in shop order, each label once, at most `max`. */
export function dedupeSizes(sizes: RetailSize[], max = 30): RetailSize[] {
  const out: RetailSize[] = [];
  for (const size of sizes) {
    const existing = out.find((s) => s.label === size.label);
    if (existing) existing.inStock ||= size.inStock;
    else if (out.length < max) out.push({ ...size });
  }
  return out;
}

/** Stored sizes (`listings.sizes`), validated rather than trusted. */
export function readStoredSizes(value: unknown): RetailSize[] {
  if (!Array.isArray(value)) return [];
  return dedupeSizes(
    value.flatMap((v) => {
      if (typeof v !== "object" || v === null) return [];
      const { label, in_stock: inStock } = v as Record<string, unknown>;
      const normalised = typeof label === "string" ? normaliseSizeLabel(label) : null;
      return normalised && typeof inStock === "boolean" ? [{ label: normalised, inStock }] : [];
    }),
  );
}

/** For `listings.sizes`. */
export function storedSizes(sizes: RetailSize[]): Array<{ label: string; in_stock: boolean }> {
  return sizes.map((s) => ({ label: s.label, in_stock: s.inStock }));
}
