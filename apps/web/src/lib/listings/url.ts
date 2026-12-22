/**
 * Which pasted links FitDNA accepts, and the canonical form each is stored under.
 *
 * Eight sites are known: six resale marketplaces and two retailers (SSENSE, END.),
 * each with exact rules for what a single listing's link looks like. A link to any
 * other shop is accepted as `other` when it's a public web address that isn't
 * obviously a search, cart or category page; whether it's really a product, and
 * whether that product is a top or jacket, is decided once the page has been read
 * (src/lib/listings/page.ts), and anything else is turned away and forgotten.
 *
 * Search and category pages are refused as pasted links. Saved searches do fetch
 * search pages, on a schedule, but only behind SCHEDULED_SCRAPING_ENABLED, which stays
 * off for real users until the terms-of-service review (design/ROADMAP.md). The
 * canonical URL drops tracking and share parameters, so the same listing pasted twice
 * is fetched once, and so nothing identifying the person who shared the link is kept.
 */

export type KnownMarketplace = "ebay" | "grailed" | "poshmark" | "mercari" | "depop" | "vinted" | "ssense" | "end";

/** `other`: a product page on any other shop, recognised from the page itself. */
export type Marketplace = KnownMarketplace | "other";

/** Resale: one item in one size, measured by its seller. Retail: one product in many sizes, with stock per size. */
export type MarketplaceKind = "resale" | "retail";

interface MarketplaceRule {
  label: string;
  kind: MarketplaceKind;
  /** Registrable domains, without "www." or "m.". */
  domains: readonly string[];
  /** Matches the path of a single listing. */
  listing: RegExp;
  canonical: (domain: string, match: RegExpMatchArray) => string;
}

export const MARKETPLACES: Record<KnownMarketplace, MarketplaceRule> = {
  ebay: {
    label: "eBay",
    kind: "resale",
    domains: ["ebay.com", "ebay.ca", "ebay.co.uk", "ebay.com.au", "ebay.ie", "ebay.de", "ebay.fr", "ebay.it", "ebay.es"],
    listing: /^\/itm\/(?:[^/]+\/)?(\d{9,15})\/?$/,
    canonical: (domain, m) => `https://www.${domain}/itm/${m[1]}`,
  },
  grailed: {
    label: "Grailed",
    kind: "resale",
    domains: ["grailed.com"],
    listing: /^\/listings\/(\d{3,12})(?:-[^/]*)?\/?$/,
    canonical: (_domain, m) => `https://www.grailed.com/listings/${m[1]}`,
  },
  poshmark: {
    label: "Poshmark",
    kind: "resale",
    domains: ["poshmark.com", "poshmark.ca"],
    // The listing id is the trailing 24 hex characters; the slug before it is kept
    // because the site may not resolve a bare id.
    listing: /^\/listing\/((?:[A-Za-z0-9]+-)*[0-9a-f]{24})\/?$/,
    canonical: (domain, m) => `https://${domain}/listing/${m[1]}`,
  },
  mercari: {
    label: "Mercari",
    kind: "resale",
    domains: ["mercari.com"],
    listing: /^\/(?:us\/)?item\/(m\d{6,15})\/?$/,
    canonical: (_domain, m) => `https://www.mercari.com/us/item/${m[1]}/`,
  },
  depop: {
    label: "Depop",
    kind: "resale",
    domains: ["depop.com"],
    // "<seller>-<item words>"; seller names can contain "_" and ".".
    listing: /^\/products\/([a-z0-9_.]+(?:-[a-z0-9_.]+)+)\/?$/,
    canonical: (_domain, m) => `https://www.depop.com/products/${m[1]}/`,
  },
  vinted: {
    label: "Vinted",
    kind: "resale",
    domains: ["vinted.com", "vinted.ca", "vinted.co.uk", "vinted.fr", "vinted.de", "vinted.it", "vinted.es", "vinted.nl", "vinted.be"],
    listing: /^\/items\/(\d{3,15})(?:-[^/]*)?\/?$/,
    canonical: (domain, m) => `https://www.${domain}/items/${m[1]}`,
  },
  ssense: {
    label: "SSENSE",
    kind: "retail",
    domains: ["ssense.com"],
    // /<locale>/<section>/product/<designer>/<name>/<id>. The locale sets the currency, so it's kept.
    listing: /^\/([a-z]{2}-[a-z]{2})\/(men|women|everything-else)\/product\/([a-z0-9-]+)\/([a-z0-9-]+)\/(\d{6,10})\/?$/,
    canonical: (_domain, m) => `https://www.ssense.com/${m[1]}/${m[2]}/product/${m[3]}/${m[4]}/${m[5]}`,
  },
  end: {
    label: "END.",
    kind: "retail",
    domains: ["endclothing.com"],
    // A Shopify store: /products/<handle>, with an optional locale ("/en-us/"). Stored
    // without it; the scraper asks for the Canadian store (SCRAPE_COUNTRY).
    listing: /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?products\/([a-z0-9][a-z0-9-]{2,200})\/?$/,
    canonical: (_domain, m) => `https://www.endclothing.com/products/${m[1]}`,
  },
};

export const MARKETPLACE_ORDER: KnownMarketplace[] = ["ebay", "grailed", "poshmark", "mercari", "depop", "vinted", "ssense", "end"];

/** The site's name: a known marketplace's label, or another shop's address ("uniqlo.com"). */
export function marketplaceLabel(marketplace: string, site?: string | null): string {
  if (marketplace === "other") return site ?? "Online shop";
  return MARKETPLACES[marketplace as KnownMarketplace]?.label ?? marketplace;
}

/** Resale or retail for a known site; null for other shops, where the page decides (page.ts). */
export function marketplaceKind(marketplace: string): MarketplaceKind | null {
  return MARKETPLACES[marketplace as KnownMarketplace]?.kind ?? null;
}

export function isRetail(marketplace: string): boolean {
  return marketplaceKind(marketplace) === "retail";
}

/** The sites FitDNA knows best, for hints. Any other shop's product link works too. */
export const SUPPORTED_SITES = "eBay, Grailed, Poshmark, Mercari, Depop, Vinted, SSENSE and END.";

export type ParsedListingUrl =
  | { ok: true; marketplace: Marketplace; canonicalUrl: string; site?: string }
  | { ok: false; message: string };

const MAX_URL_LENGTH = 2000;

function fail(message: string): ParsedListingUrl {
  return { ok: false, message };
}

/** Accepts a pasted listing link, with or without "https://", and returns its canonical form. */
export function parseListingUrl(input: string): ParsedListingUrl {
  const raw = input.trim();
  if (!raw) return fail("Paste a link to a listing.");
  if (raw.length > MAX_URL_LENGTH) return fail("That link is too long to be a listing.");

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return fail("That doesn't look like a link. Copy it from your browser's address bar.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return fail("Paste a web link, starting with https://.");
  if (url.username || url.password || url.port) return fail("That doesn't look like a normal listing link.");

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const domain = host.replace(/^(?:www|m)\./, "");
  const marketplace = MARKETPLACE_ORDER.find((m) => MARKETPLACES[m].domains.includes(domain));
  if (!marketplace) return parseShopUrl(url, host);

  const rule = MARKETPLACES[marketplace];
  const match = url.pathname.match(rule.listing);
  if (!match) {
    return fail(`That's a ${rule.label} page, but not a single listing. Open the listing itself and copy its link.`);
  }
  return { ok: true, marketplace, canonicalUrl: rule.canonical(domain, match) };
}

// ---------------------------------------------------------------------------
// Any other shop
// ---------------------------------------------------------------------------

/**
 * Top-level names that are never a shop on the public web. Firecrawl, not our server,
 * fetches the page, but there's no reason to ask it for a private address either.
 */
const PRIVATE_TLDS = new Set(["localhost", "local", "localdomain", "internal", "intranet", "corp", "lan", "home", "arpa", "test", "example", "invalid", "onion"]);

/** A public DNS name: dotted, valid labels, an alphabetic top-level domain, never an IP address. */
export function isPublicHost(host: string): boolean {
  if (host.length > 253 || !host.includes(".") || host.startsWith("[") || host.includes(":")) return false;
  if (/^\d+(?:\.\d+){3}$/.test(host)) return false;
  const labels = host.split(".");
  if (!labels.every((l) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))) return false;
  const tld = labels[labels.length - 1];
  return /^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(tld) && !PRIVATE_TLDS.has(tld);
}

/** Pages that are never a single product: search, basket, account, a whole collection, help pages. */
const NOT_A_PRODUCT_PATH =
  /^\/(?:[a-z]{2}(?:[-_][a-z]{2})?\/)?(?:(?:search|cart|basket|checkout|account|login|signin|sign-in|register|wishlist|help|blogs?|pages)(?:\/|$)|collections?\/[^/]+\/?$)/i;

/** Query parameters that mean "search results". */
const SEARCH_PARAMS = ["q", "query", "search", "s", "keyword", "keywords", "search_text", "_nkw"];

/** Query parameters some shops need to identify a product; every other parameter is dropped. */
const PRODUCT_PARAMS = new Set(["id", "pid", "product", "product_id", "productid", "item", "item_id", "itemid", "sku", "p", "prod", "style", "style_id", "styleid"]);

const MAX_CANONICAL_LENGTH = 500;

function parseShopUrl(url: URL, host: string): ParsedListingUrl {
  if (!isPublicHost(host)) return fail("That isn't a public shop's address. Copy the product's link from your browser.");
  const path = url.pathname.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
  const searching = SEARCH_PARAMS.some((p) => url.searchParams.has(p));
  if (path === "/" || NOT_A_PRODUCT_PATH.test(path) || searching) {
    return fail("That looks like a shop's home, search or category page. Open the product itself and copy its link.");
  }

  const kept = [...url.searchParams]
    .filter(([key, value]) => PRODUCT_PARAMS.has(key.toLowerCase()) && value.length > 0 && value.length <= 80)
    .sort(([a], [b]) => a.localeCompare(b));
  const query = kept.length > 0 ? `?${new URLSearchParams(kept).toString()}` : "";
  const canonicalUrl = `https://${host}${path}${query}`;
  if (canonicalUrl.length > MAX_CANONICAL_LENGTH) return fail("That link is too long to be a listing.");
  return { ok: true, marketplace: "other", canonicalUrl, site: host.replace(/^(?:www|m)\./, "") };
}
