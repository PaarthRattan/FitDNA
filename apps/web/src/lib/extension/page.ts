import { extractListing } from "@/lib/listings/extract-measurements";
import { effectiveListing, type EffectiveListing } from "@/lib/listings/fit";
import { readPageFacts } from "@/lib/listings/metadata";
import { parseListingUrl, type Marketplace } from "@/lib/listings/url";
import { PAGE_META_KEYS, PAGE_META_MAX, PAGE_TEXT_MAX, type PageReading } from "./types";

/**
 * Turning what the extension read off a page into a listing the fit engine can use.
 * Everything here came from a user's browser, so it's validated, used for that user's
 * own answer, and never written to the shared listing tables.
 */

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parsePageReading(body: unknown): PageReading | null {
  if (!isObject(body) || typeof body.url !== "string" || typeof body.text !== "string") return null;
  const raw = isObject(body.meta) ? body.meta : {};
  const meta: PageReading["meta"] = {};
  for (const key of PAGE_META_KEYS) {
    const value = raw[key];
    if (typeof value === "string") meta[key] = value.slice(0, PAGE_META_MAX);
  }
  return {
    url: body.url,
    title: typeof body.title === "string" ? body.title.slice(0, 500) : "",
    meta,
    text: body.text.slice(0, PAGE_TEXT_MAX),
  };
}

export interface PageListing {
  marketplace: Marketplace;
  canonicalUrl: string;
  effective: EffectiveListing;
}

/** The listing on the page, or null when the page isn't a single listing on a supported site. */
export function listingFromPage(page: PageReading): PageListing | null {
  const parsed = parseListingUrl(page.url);
  if (!parsed.ok) return null;

  // Some of these sites change listing without reloading the page, and can leave the
  // last listing's meta tags behind. When the tags name another page, don't use them.
  const tagged = page.meta["og:url"] ? parseListingUrl(page.meta["og:url"]) : null;
  const stale = tagged?.ok && tagged.canonicalUrl !== parsed.canonicalUrl;
  const facts = readPageFacts(stale ? { title: page.title } : { title: page.title, ...page.meta }, []);

  // Plain text, not markdown: a bracket here is never a link, and thousands of them are slow to rule out.
  const markdown = page.text.replace(/[[\]]/g, " ");
  const extraction = extractListing({ title: facts.title, markdown, description: facts.description });
  const row = {
    title: facts.title,
    size_label: extraction.sizeLabel,
    condition: extraction.condition ?? facts.condition,
    seller_rating: null,
  };
  return {
    marketplace: parsed.marketplace,
    canonicalUrl: parsed.canonicalUrl,
    effective: effectiveListing(row, [{ source: "seller", fields: extraction }], null),
  };
}
