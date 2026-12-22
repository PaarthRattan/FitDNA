import { extractSize } from "@/lib/listings/extract-measurements";
import { normaliseSizeLabel, sortSizes } from "@/lib/listings/sizes";
import { parseListingUrl } from "@/lib/listings/url";
import { SEARCH_MAX_RESULTS } from "./constants";
import type { SearchSite } from "./sites";

/**
 * Reads a search results page (Firecrawl's markdown) into result cards. Pure, so it's
 * unit-tested on fixtures shaped like each site's results (checked 2026-11-19).
 *
 * Every link on the page is checked with the same rules as a pasted link, and only the
 * site's own single-listing links count, so navigation, filters and "watch" links are
 * ignored. A card is the page text from a listing's first link to the next listing's:
 * its title comes from the photo's alt text (or the link text), its price from the
 * first amount in it, and its size from where each site puts it.
 */

export interface SearchCard {
  canonicalUrl: string;
  title: string | null;
  price: number | null;
  currency: string | null;
  /** Resale: the one size on the card ("Size L · Arc'teryx" on eBay). */
  sizeLabel: string | null;
  /** Retail: the sizes the card says are available (END.). */
  sizes: string[];
  /** Kept as a URL only; never fetched. */
  imageUrl: string | null;
}

const TITLE_MAX = 200;
const URL_MAX = 500;
const CARD_MAX_CHARS = 4000;

interface Mention {
  start: number;
  close: number;
  canonicalUrl: string;
}

/** Where the markdown link ending at `close` (its "](") starts, allowing an image link nested inside. */
function linkStart(md: string, close: number): number {
  let depth = 0;
  for (let i = close - 1; i >= 0 && close - i < CARD_MAX_CHARS; i--) {
    if (md[i] === "]") depth++;
    else if (md[i] === "[") {
      if (depth === 0) return i;
      depth--;
    }
  }
  return close;
}

function mentions(md: string, site: SearchSite): Mention[] {
  const out: Mention[] = [];
  for (const m of md.matchAll(/\]\((https?:\/\/[^\s)]{1,1000})(?:\s+"[^"]*")?\)/g)) {
    const parsed = parseListingUrl(m[1]);
    if (!parsed.ok || parsed.marketplace !== site) continue;
    out.push({ start: linkStart(md, m.index), close: m.index, canonicalUrl: parsed.canonicalUrl });
  }
  return out;
}

const MONEY = /(CA\$|C\s?\$|US\$|AU\$|A\$|£|€|\$)\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/;
const SYMBOL_CURRENCY: Record<string, string> = { CA$: "CAD", C$: "CAD", "C $": "CAD", US$: "USD", AU$: "AUD", A$: "AUD", "£": "GBP", "€": "EUR" };

function money(text: string, bareDollar: string): { price: number; currency: string } | null {
  const m = text.match(MONEY);
  if (!m) return null;
  const price = Number(`${m[2].replace(/,/g, "")}.${m[3] ?? "0"}`);
  if (!Number.isFinite(price) || price <= 0 || price >= 1e8) return null;
  return { price, currency: SYMBOL_CURRENCY[m[1]] ?? bareDollar };
}

function clean(text: string): string | null {
  const t = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\\+/g, " ")
    .replace(/\*\*|__/g, "")
    .replace(/\s*Image \d+ of \d+\s*$/i, "")
    .replace(/\s*Opens in a new window or tab\s*$/i, "")
    .replace(/^Navigate to:\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return t ? t.slice(0, TITLE_MAX) : null;
}

function firstImage(text: string): { alt: string; url: string } | null {
  const m = text.match(/!\[([^\]]*)\]\((https:\/\/[^\s)]+)\)/);
  return m && m[2].length <= URL_MAX ? { alt: m[1], url: m[2] } : null;
}

/** A line that's only a size, as END. lists the sizes in stock on each card. */
const SIZE_LINE = /^(?:X{0,3}-?(?:Small|Large)|Medium|XXS|XS|S|M|L|XL|XXL|XXXL|One Size)$/i;

/** Where each site puts the size on a card. */
function cardSize(site: SearchSite, linkText: string, card: string): { sizeLabel: string | null; sizes: string[] } {
  if (site === "ebay") {
    const m = card.match(/^\s*Size\s+([^·\n]{1,20}?)\s+·/m);
    return { sizeLabel: m ? normaliseSizeLabel(m[1]) : null, sizes: [] };
  }
  if (site === "grailed") {
    // The link text is: listed when, (age), designer, size, title, one per line.
    const parts = linkText
      .split(/\\+\s*\n/)
      .map((p) => p.replace(/\\/g, "").trim())
      .filter(Boolean);
    const size = parts.length >= 3 ? parts[parts.length - 2] : null;
    return { sizeLabel: size && size.length <= 12 ? normaliseSizeLabel(size) : null, sizes: [] };
  }
  if (site === "end") {
    const sizes = card
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => SIZE_LINE.test(l))
      .map((l) => normaliseSizeLabel(l)!)
      .filter((s, i, a) => a.indexOf(s) === i);
    return { sizeLabel: null, sizes: sortSizes(sizes.map((label) => ({ label, inStock: true }))).map((s) => s.label) };
  }
  return { sizeLabel: null, sizes: [] };
}

/** The search's result cards, in page order, each listing once. `bareDollar` is the currency a plain "$" means. */
export function readSearchResults(site: SearchSite, markdown: string, bareDollar: string): SearchCard[] {
  const all = mentions(markdown, site);
  const firsts: Mention[] = [];
  for (const m of all) if (!firsts.some((f) => f.canonicalUrl === m.canonicalUrl)) firsts.push(m);

  return firsts.slice(0, SEARCH_MAX_RESULTS).map((m, i) => {
    const end = Math.min(firsts[i + 1]?.start ?? markdown.length, m.start + CARD_MAX_CHARS);
    const card = markdown.slice(m.start, end);
    const linkText = markdown.slice(m.start + 1, m.close);
    const image = firstImage(card);
    // END. cards carry the name as a heading; their photos' alt text can be a placeholder.
    const heading = site === "end" ? card.match(/^\s*#{2,4}\s+(.+)$/m)?.[1] : undefined;
    const title = clean(heading ?? "") ?? clean(image?.alt ?? "") ?? clean(linkText);
    const amount = money(card, bareDollar);
    const size = cardSize(site, linkText, card);
    // Resale sellers often put the size only in the title ("… Jacket Size M").
    const fromTitle = site !== "ssense" && site !== "end" && !size.sizeLabel && title ? extractSize(title) : null;
    return {
      canonicalUrl: m.canonicalUrl,
      title,
      price: amount?.price ?? null,
      currency: amount?.currency ?? null,
      sizeLabel: size.sizeLabel ?? (fromTitle ? normaliseSizeLabel(fromTitle) : null),
      sizes: size.sizes,
      imageUrl: image?.url ?? null,
    };
  });
}
