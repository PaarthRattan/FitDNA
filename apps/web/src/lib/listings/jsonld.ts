import type { Condition } from "@/lib/fit/score";
import { parsePrice } from "./metadata";
import { dedupeSizes, normaliseSizeLabel, type RetailSize } from "./sizes";

/**
 * The schema.org product data a page embeds as JSON-LD: name, brand, price, photos
 * and, for shops that list each size as a variant (END.'s Shopify `ProductGroup`),
 * stock for every size. Read with string matching from the raw HTML, so it needs no
 * DOM and runs on the server and on what the extension sends. Pure; everything read
 * is validated, and anything unrecognised is left out.
 */

export interface JsonLdProduct {
  name: string | null;
  brand: string | null;
  price: number | null;
  currency: string | null;
  /** Overall availability, when the page states it. */
  inStock: boolean | null;
  images: string[];
  /** One per variant size, in the page's order. Empty when the page has no variants. */
  sizes: RetailSize[];
  /** From `itemCondition`: new, or a used grade. */
  condition: Condition | null;
  /** The shop's own category and breadcrumb names ("Men > Jackets > Parkas"), for telling what the product is. */
  categoryText: string | null;
}

const MAX_BLOCK_CHARS = 300_000;
const MAX_IMAGES = 20;
const NAME_MAX = 200;
const URL_MAX = 500;

type Node = Record<string, unknown>;

const isNode = (v: unknown): v is Node => typeof v === "object" && v !== null && !Array.isArray(v);

/** Every JSON-LD block that mentions a product or breadcrumbs, parsed. Malformed blocks are skipped. */
export function jsonLdBlocks(html: string): unknown[] {
  const out: unknown[] = [];
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(re)) {
    const text = match[1].trim();
    if (!text || text.length > MAX_BLOCK_CHARS || !/"(?:Product(?:Group)?|BreadcrumbList)"/.test(text)) continue;
    try {
      out.push(JSON.parse(text));
    } catch {
      // Not valid JSON; some sites ship broken blocks.
    }
  }
  return out;
}

/** Top-level nodes, arrays and `@graph` lists, flattened. */
function nodes(blocks: unknown[]): Node[] {
  const out: Node[] = [];
  const visit = (v: unknown, depth: number) => {
    if (depth > 3) return;
    if (Array.isArray(v)) v.forEach((x) => visit(x, depth + 1));
    else if (isNode(v)) {
      out.push(v);
      if (Array.isArray(v["@graph"])) visit(v["@graph"], depth + 1);
    }
  };
  blocks.forEach((b) => visit(b, 0));
  return out;
}

function hasType(node: Node, type: string): boolean {
  const t = node["@type"];
  return t === type || (Array.isArray(t) && t.includes(type));
}

function text(value: unknown, max = NAME_MAX): string | null {
  if (typeof value === "string" && value.trim()) return value.replace(/\s+/g, " ").trim().slice(0, max);
  if (isNode(value)) return text(value.name, max);
  return null;
}

function price(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 && value < 1e8 ? Math.round(value * 100) / 100 : null;
  return typeof value === "string" ? parsePrice(value) : null;
}

/** schema.org availability → in stock or not; null when it says neither. */
export function availability(value: unknown): boolean | null {
  if (typeof value !== "string") return null;
  const key = value.split("/").pop()!.toLowerCase();
  if (["instock", "limitedavailability", "onlineonly"].includes(key)) return true;
  if (["outofstock", "soldout", "discontinued", "preorder", "presale", "backorder", "instoreonly"].includes(key)) return false;
  return null;
}

interface OfferFacts {
  price: number | null;
  currency: string | null;
  inStock: boolean | null;
}

function readOffers(value: unknown): OfferFacts {
  const offers = (Array.isArray(value) ? value : [value]).filter(isNode);
  const facts: OfferFacts = { price: null, currency: null, inStock: null };
  for (const offer of offers) {
    const amount = price(offer.price ?? offer.lowPrice);
    const currency = typeof offer.priceCurrency === "string" && /^[A-Z]{3}$/.test(offer.priceCurrency) ? offer.priceCurrency : null;
    if (facts.price === null && amount !== null && currency) Object.assign(facts, { price: amount, currency });
    const stock = availability(offer.availability);
    if (stock !== null) facts.inStock = (facts.inStock ?? false) || stock;
    if (isNode(offer.offers) || Array.isArray(offer.offers)) {
      const nested = readOffers(offer.offers);
      if (facts.price === null && nested.price !== null) Object.assign(facts, { price: nested.price, currency: nested.currency });
      if (nested.inStock !== null) facts.inStock = (facts.inStock ?? false) || nested.inStock;
    }
  }
  return facts;
}

function images(value: unknown): string[] {
  const out: string[] = [];
  for (const v of Array.isArray(value) ? value : [value]) {
    const raw = typeof v === "string" ? v : isNode(v) && typeof v.url === "string" ? v.url : null;
    // SSENSE's JSON-LD photo has a template placeholder in it; the page's og:image is the usable one.
    if (!raw || raw.length > URL_MAX || raw.includes("__")) continue;
    try {
      const url = new URL(raw);
      if (url.protocol === "https:" && !out.includes(url.href)) out.push(url.href);
    } catch {
      // Not a URL.
    }
  }
  return out;
}

/** A variant's size: its `size` property, or what follows the last " - " in its name ("… Jacket - XLarge"). */
function variantSize(variant: Node): string | null {
  const explicit = text(variant.size, 40);
  if (explicit) return normaliseSizeLabel(explicit);
  const name = text(variant.name);
  const at = name?.lastIndexOf(" - ") ?? -1;
  return name && at > 0 ? normaliseSizeLabel(name.slice(at + 3)) : null;
}

/** schema.org itemCondition → ours. "Used" says little, so it's the middle grade. */
function condition(value: unknown): Condition | null {
  if (typeof value !== "string") return null;
  const key = value.split("/").pop()!.toLowerCase();
  if (key === "newcondition") return "new";
  if (key === "usedcondition" || key === "refurbishedcondition") return "good";
  if (key === "damagedcondition") return "poor";
  return null;
}

/** The product's `category` plus every breadcrumb name on the page, joined. */
function categoryText(product: Node, all: Node[]): string | null {
  const parts: string[] = [];
  for (const c of Array.isArray(product.category) ? product.category : [product.category]) {
    const t = text(c, 120);
    if (t) parts.push(t);
  }
  for (const crumbs of all.filter((n) => hasType(n, "BreadcrumbList"))) {
    for (const item of Array.isArray(crumbs.itemListElement) ? crumbs.itemListElement.filter(isNode).slice(0, 10) : []) {
      const t = text(item.name, 60) ?? (isNode(item.item) ? text(item.item.name, 60) : null);
      if (t) parts.push(t);
    }
  }
  return parts.length > 0 ? parts.join(" > ").slice(0, 400) : null;
}

/** The page's main product: a ProductGroup with variants if there is one, else the first Product. */
export function readJsonLdProduct(html: string): JsonLdProduct | null {
  const all = nodes(jsonLdBlocks(html));
  const group = all.find((n) => hasType(n, "ProductGroup"));
  const product = group ?? all.find((n) => hasType(n, "Product"));
  if (!product) return null;

  const variants = group && Array.isArray(group.hasVariant) ? group.hasVariant.filter(isNode).slice(0, 60) : [];
  const sizes: RetailSize[] = [];
  let facts = readOffers(product.offers);
  for (const variant of variants) {
    const offer = readOffers(variant.offers);
    if (facts.price === null && offer.price !== null) facts = { ...facts, price: offer.price, currency: offer.currency };
    const label = variantSize(variant);
    if (label && offer.inStock !== null) sizes.push({ label, inStock: offer.inStock });
  }
  const variantStock = sizes.length > 0 ? sizes.some((s) => s.inStock) : null;
  const offers = (Array.isArray(product.offers) ? product.offers : [product.offers]).filter(isNode);
  const itemCondition = condition(product.itemCondition) ?? offers.map((o) => condition(o.itemCondition)).find((c) => c !== null) ?? null;

  return {
    name: text(product.name),
    brand: text(product.brand, 80),
    price: facts.price,
    currency: facts.price !== null ? facts.currency : null,
    inStock: facts.inStock ?? variantStock,
    images: [...images(product.image), ...variants.flatMap((v) => images(v.image))].filter((u, i, a) => a.indexOf(u) === i).slice(0, MAX_IMAGES),
    sizes: dedupeSizes(sizes),
    condition: itemCondition,
    categoryText: categoryText(product, all),
  };
}
