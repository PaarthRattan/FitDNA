/**
 * Title, price and images from a scraped page's metadata. Firecrawl returns page
 * meta tags as loosely typed values (a string, or an array when a tag repeats) and
 * doesn't document how product price tags are keyed, so every read is defensive and
 * anything unrecognised is left out.
 */

import type { Condition } from "@/lib/fit/score";

export interface PageFacts {
  title: string | null;
  price: number | null;
  currency: string | null;
  imageUrls: string[];
  /** The description meta tag. Some sites (Depop) put the seller's text only here. */
  description: string | null;
  /** From a `product:condition` tag, when the page has one. */
  condition: Condition | null;
}

const DESCRIPTION_MAX = 5000;

/** `product:condition` values (Open Graph / schema.org style) to ours. "used" says little, so it's the middle. */
const META_CONDITIONS: Record<string, Condition> = {
  new: "new",
  newcondition: "new",
  used: "good",
  usedcondition: "good",
};

const TITLE_MAX = 200;
/** Image URLs passed on for the import to choose the listing's photos from. */
const MAX_IMAGE_CANDIDATES = 200;
const URL_MAX = 500;

const PRICE_KEYS = ["product:price:amount", "og:price:amount", "productPriceAmount", "ogPriceAmount"];
const CURRENCY_KEYS = ["product:price:currency", "og:price:currency", "productPriceCurrency", "ogPriceCurrency"];

/** " | Grailed", " - eBay" and similar site suffixes on page titles. */
const SITE_SUFFIX = /\s+[|\-–—:]\s+(?:(?:grailed|ebay|poshmark|mercari|depop|vinted|ssense)\b|end\.(?=\s|$)).*$/i;
const EBAY_SUFFIX = /\s+\|\s+ebay$/i;

function firstString(value: unknown): string | null {
  const v = Array.isArray(value) ? value[0] : value;
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function pick(meta: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const v = firstString(meta[key]);
    if (v) return v;
  }
  return null;
}

/** The title's first line, without the site's name. Depop's titles run on into the description. */
export function cleanTitle(raw: string | null): string | null {
  if (!raw) return null;
  const firstLine = raw.split(/\n/).find((line) => line.trim()) ?? "";
  const title = firstLine.replace(EBAY_SUFFIX, "").replace(SITE_SUFFIX, "").replace(/\s+/g, " ").trim();
  return title ? title.slice(0, TITLE_MAX) : null;
}

/** "1,234.50" or "$185" → 1234.5 / 185. Null for anything else. */
export function parsePrice(raw: string | null): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^\d.,]/g, "").replace(/,(?=\d{3}\b)/g, "");
  if (!/^\d{1,8}(?:[.,]\d{1,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function httpsUrls(values: unknown[]): string[] {
  const out: string[] = [];
  for (const v of values) {
    if (typeof v !== "string" || v.length > URL_MAX) continue;
    try {
      const url = new URL(v);
      if (url.protocol === "https:" && !out.includes(url.href)) out.push(url.href);
    } catch {
      // Not a URL; skip it.
    }
  }
  return out.slice(0, MAX_IMAGE_CANDIDATES);
}

export function readPageFacts(metadata: Record<string, unknown>, images: unknown): PageFacts {
  const rawCurrency = pick(metadata, CURRENCY_KEYS)?.toUpperCase() ?? null;
  const currency = rawCurrency && /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : null;
  const price = parsePrice(pick(metadata, PRICE_KEYS));
  const ogImage = metadata.ogImage ?? metadata["og:image"];
  // A price without a currency can't be shown or compared, so both or neither are kept.
  const priced = price !== null && currency !== null;
  const metaCondition = pick(metadata, ["product:condition", "og:condition"])?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
  return {
    title: cleanTitle(pick(metadata, ["ogTitle", "og:title", "title"])),
    price: priced ? price : null,
    currency: priced ? currency : null,
    description: pick(metadata, ["description", "ogDescription", "og:description"])?.slice(0, DESCRIPTION_MAX) ?? null,
    condition: META_CONDITIONS[metaCondition] ?? null,
    imageUrls: httpsUrls([...(Array.isArray(ogImage) ? ogImage : [ogImage]), ...(Array.isArray(images) ? images : [])]),
  };
}
