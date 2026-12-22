import { effectiveListing, type EffectiveListing, type FitContext } from "@/lib/listings/fit";
import { pageVerdict, readListingPage, type PageReading as ListingPageReading } from "@/lib/listings/page";
import { recommendRetailSize } from "@/lib/listings/retail";
import { marketplaceLabel, parseListingUrl, type Marketplace } from "@/lib/listings/url";
import { PAGE_DATA_MAX, PAGE_META_KEYS, PAGE_META_MAX, PAGE_TEXT_MAX, type PageReading } from "./types";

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
    data: typeof body.data === "string" ? body.data.slice(0, PAGE_DATA_MAX) : "",
  };
}

export interface PageListing {
  marketplace: Marketplace;
  /** The site's name, for display. */
  site: string;
  canonicalUrl: string;
  effective: EffectiveListing;
  /** The same listing in one of the shop's sizes. */
  inSize: (label: string) => EffectiveListing;
  /** Shops that sell it in several sizes. */
  retail: ListingPageReading["retail"];
}

/** The listing on the page, or null when the page isn't a single clothing listing. */
export function listingFromPage(page: PageReading): PageListing | null {
  const parsed = parseListingUrl(page.url);
  if (!parsed.ok) return null;

  // Some resale sites change listing without reloading the page, and can leave the
  // last listing's tags and data behind. When the tags name another page, don't use them.
  const tagged = page.meta["og:url"] ? parseListingUrl(page.meta["og:url"]) : null;
  const stale = parsed.marketplace !== "other" && tagged?.ok && tagged.canonicalUrl !== parsed.canonicalUrl;

  const reading = readListingPage({
    marketplace: parsed.marketplace,
    canonicalUrl: parsed.canonicalUrl,
    fallbackTitle: null,
    // Plain text, not markdown: a bracket here is never a link, and thousands of them are slow to rule out.
    markdown: page.text.replace(/[[\]]/g, " "),
    metadata: stale ? { title: page.title } : { title: page.title, ...page.meta },
    images: [],
    rawHtml: stale ? null : page.data,
  });
  if (pageVerdict(reading) !== "ok") return null;

  const { facts, extraction, retail } = reading;
  const inSize = (size_label: string | null) =>
    effectiveListing(
      { title: facts.title, size_label, condition: extraction.condition ?? facts.condition, seller_rating: null },
      [{ source: "seller", fields: extraction }],
      null,
    );
  return {
    marketplace: parsed.marketplace,
    site: marketplaceLabel(parsed.marketplace, parsed.site),
    canonicalUrl: parsed.canonicalUrl,
    effective: inSize(extraction.sizeLabel),
    inSize,
    retail,
  };
}

/** The page's listing for this user: a shop's product is judged in the size likely to be theirs, as on the fit map. */
export function pageView(page: PageListing, context: FitContext) {
  if (!page.retail) return { effective: page.effective, retail: null };
  const { category, stretch } = page.effective;
  const recommendation = recommendRetailSize({ category, stretch, ...page.retail, context });
  const effective = recommendation ? page.inSize(recommendation.label) : page.effective;
  return { effective, retail: { recommendation } };
}
