import { LISTING_MAX_PHOTOS } from "./constants";
import { extractListing, guessCategory, type ListingCategory, type ListingExtraction } from "./extract-measurements";
import { pickListingImages } from "./images";
import { readJsonLdProduct } from "./jsonld";
import { readPageFacts, type PageFacts } from "./metadata";
import { readSizeGuide, readSizeOptions, type SizeGuideRow } from "./retail";
import { sortSizes, type RetailSize } from "./sizes";
import { marketplaceKind, type Marketplace, type MarketplaceKind } from "./url";

/**
 * Everything FitDNA keeps from one listing page, read from the page's text, meta tags
 * and (when available) raw HTML. Used for pages Firecrawl fetched and, later, pages the
 * browser extension sends. Pure: the caller fetches, hashes and stores.
 *
 * Resale pages: the seller's measurements from the text (regex; the AI reading is the
 * caller's), size and condition. Retail pages: no measurement reading at all. Their
 * text is the shop's ("Model is 6ft with a 90cm chest", a body size guide), which the
 * regex would misread as the garment's; sizes and stock come from structured data and
 * the size picker instead, and the brand's body size guide is kept for retail.ts.
 *
 * Other shops (`other`): the page decides. It's retail-like when it sells several
 * sizes or says it's new, resale-like when it's used or one size; and before anything
 * is kept, `pageVerdict` checks that it's a product page and that the product is
 * clothing (a top or jacket, or clothing FitDNA can't yet tell the type of).
 */

export interface PageInput {
  marketplace: Marketplace;
  canonicalUrl: string;
  /** The title already stored, used when the page has none. */
  fallbackTitle: string | null;
  markdown: string;
  metadata: Record<string, unknown>;
  images: unknown;
  rawHtml: string | null;
}

/** What an other shop's page says about itself. */
export interface PageSignals {
  /** It has product data (JSON-LD or microdata, `og:type` product, or a product price tag). */
  product: boolean;
  /** Something says it's clothing: a garment word, letter sizes, or an apparel category. */
  apparel: boolean;
}

export interface PageReading {
  facts: PageFacts;
  extraction: ListingExtraction;
  photos: string[];
  /** Retail-style pages only. */
  retail: { sizes: RetailSize[]; guide: SizeGuideRow[] | null } | null;
  /** What the content hash is computed over: changes when the readable page changes. */
  hashInput: string;
  /** The text the measurements were read from (other shops' with model sentences and body size guides removed), for the AI reading. */
  text: { markdown: string; description: string | null };
  /** Other shops only. */
  signals: PageSignals | null;
}

const LETTER_SIZE = /^(?:XXS|XS|S|M|L|XL|XXL|XXXL)$/;
const APPAREL_WORDS = /\b(?:apparel|clothing|clothes|menswear|womenswear|outerwear|tops?|knitwear|garments?)\b/i;

const META_PRODUCT_KEYS = ["og:type", "ogType"];
const META_SITE_NAME_KEYS = ["og:site_name", "ogSiteName"];
/** schema.org microdata, which some shops use instead of JSON-LD. */
const MICRODATA_PRODUCT = /itemtype\s*=\s*["']https?:\/\/schema\.org\/Product(?:Group)?["']|itemprop\s*=\s*["']price["']/i;
const META_PRICE_KEYS = ["product:price:amount", "og:price:amount", "productPriceAmount", "ogPriceAmount"];

function metaString(meta: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const v = Array.isArray(meta[key]) ? (meta[key] as unknown[])[0] : meta[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

/**
 * Shop text that isn't about the garment: sentences about the model ("Model is 6ft and
 * wears a size M", "with a 90cm chest") and the brand's body size guide. Removed before
 * an other shop's text is read for measurements.
 */
export function stripShopNoise(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().startsWith("|")) {
      let end = i;
      while (end + 1 < lines.length && lines[end + 1].trim().startsWith("|")) end++;
      const table = lines.slice(i, end + 1).join("\n");
      if (!readSizeGuide(table)) out.push(table);
      i = end;
      continue;
    }
    out.push(lines[i].replace(/[^.!\n]*\bmodels?\b[^.!\n]*\b(?:is|are|wears?|wearing|height|tall|chest)\b[^.!\n]*[.!]?/gi, " "));
  }
  return out.join("\n");
}

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The shop's own name, from its address: "www.sportinglife.ca" → "sportinglife", "shop.example-brand.co.uk" → "examplebrand". */
function hostName(url: string): string | null {
  try {
    const labels = new URL(url).hostname.split(".").filter((l) => !["www", "m", "shop", "store", "en"].includes(l));
    const named = labels.slice(0, -1).filter((l) => !["co", "com", "org", "net"].includes(l));
    return named.sort((a, b) => b.length - a.length)[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * The title without the shop's name at the end ("Fleece Jacket | Patagonia | Sporting
 * Life Online" → "Fleece Jacket | Patagonia"). A trailing part is dropped only when it
 * names the shop itself, so a brand name in the title stays.
 */
export function stripShopName(title: string, names: Array<string | null>): string {
  const keys = names.map((n) => (n ? squash(n) : "")).filter((k) => k.length >= 3);
  let out = title;
  for (let i = 0; i < 2; i++) {
    const m = out.match(/^(.+?)\s+[|–—-]\s+([^|–—]+)$/);
    const tail = m ? squash(m[2]) : "";
    if (!m || !tail || !keys.some((k) => tail.includes(k) || k.includes(tail))) break;
    out = m[1].trim();
  }
  return out;
}

function decideKind(marketplace: Marketplace, sizes: RetailSize[], condition: string | null): MarketplaceKind {
  const known = marketplaceKind(marketplace);
  if (known) return known;
  if (condition !== null && condition !== "new") return "resale";
  return sizes.length >= 2 || condition === "new" ? "retail" : "resale";
}

export function readListingPage(input: PageInput): PageReading {
  const meta = readPageFacts(input.metadata, input.images);
  const product = input.rawHtml ? readJsonLdProduct(input.rawHtml) : null;
  const priced = meta.price !== null;
  const facts: PageFacts = {
    ...meta,
    title: meta.title ?? product?.name ?? input.fallbackTitle,
    price: priced ? meta.price : (product?.price ?? null),
    currency: priced ? meta.currency : (product?.price != null ? product.currency : null),
  };
  const other = input.marketplace === "other";
  if (other && facts.title) {
    facts.title = stripShopName(facts.title, [hostName(input.canonicalUrl), metaString(input.metadata, META_SITE_NAME_KEYS)]);
  }
  const options = input.rawHtml ? readSizeOptions(input.rawHtml) : [];
  const sizes = sortSizes(product && product.sizes.length > 0 ? product.sizes : options);
  const kind = decideKind(input.marketplace, sizes, product?.condition ?? null);
  const categoryText = product?.categoryText ?? null;
  const category: ListingCategory | null = guessCategory(facts.title) ?? (other ? guessCategory(categoryText) : null);

  const signals: PageSignals | null = other
    ? {
        product:
          product !== null ||
          /product/i.test(metaString(input.metadata, META_PRODUCT_KEYS) ?? "") ||
          metaString(input.metadata, META_PRICE_KEYS) !== null ||
          MICRODATA_PRODUCT.test(input.rawHtml ?? ""),
        apparel: category !== null || sizes.some((s) => LETTER_SIZE.test(s.label)) || APPAREL_WORDS.test(categoryText ?? ""),
      }
    : null;

  if (kind === "retail") {
    // The product's own photos only: the page also shows every recommended product's.
    const photos = pickListingImages(input.marketplace, input.canonicalUrl, [...(product?.images ?? []), ...meta.imageUrls.slice(0, 1)], LISTING_MAX_PHOTOS);
    return {
      facts: { ...facts, condition: "new" },
      extraction: { measurements: {}, conflicting: [], category, sizeLabel: null, condition: "new" },
      photos,
      retail: { sizes, guide: readSizeGuide(input.markdown) },
      hashInput: JSON.stringify({ title: facts.title, price: facts.price, sizes }),
      text: { markdown: stripShopNoise(input.markdown), description: facts.description ? stripShopNoise(facts.description) : null },
      signals,
    };
  }

  const markdown = other ? stripShopNoise(input.markdown) : input.markdown;
  const description = other && facts.description ? stripShopNoise(facts.description) : facts.description;
  const extraction = extractListing({ title: facts.title, markdown, description });
  return {
    facts: other ? { ...facts, condition: facts.condition ?? product?.condition ?? null } : facts,
    extraction: other ? { ...extraction, category: extraction.category ?? category } : extraction,
    photos: pickListingImages(input.marketplace, input.canonicalUrl, facts.imageUrls, LISTING_MAX_PHOTOS),
    retail: null,
    hashInput: input.markdown + (facts.description ?? ""),
    text: { markdown, description },
    signals,
  };
}

export type PageVerdict = "ok" | "not_product" | "not_clothing";

/**
 * Whether an other shop's page is kept: it must be a product page, and the product must
 * be a top or jacket, or clothing whose type the user can pick. `aiCategory` is the AI
 * text reading's category, used only when the page's own words didn't settle it.
 * Known marketplaces are always kept (their links were already checked).
 */
export function pageVerdict(reading: PageReading, aiCategory: ListingCategory | null = null): PageVerdict {
  if (!reading.signals) return "ok";
  if (!reading.signals.product) return "not_product";
  const category = reading.extraction.category ?? aiCategory;
  if (category === "out_of_scope") return "not_clothing";
  if (category) return "ok";
  return reading.signals.apparel ? "ok" : "not_clothing";
}
