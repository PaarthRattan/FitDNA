/**
 * The sites saved searches run on, and each one's search address. Pure, so the app's
 * "Open on …" links and the scheduler build the same URL.
 *
 * Fetching search pages is automated access these sites' terms may not allow, so the
 * scheduler only runs behind SCHEDULED_SCRAPING_ENABLED, which stays off for real users
 * until the terms-of-service review (design/ROADMAP.md). Checked 2026-11-19: each of
 * these addresses returns results through Firecrawl.
 */

export type SearchSite = "grailed" | "ebay" | "ssense" | "end";
export type Department = "men" | "women";

export const SEARCH_SITES: ReadonlyArray<{ value: SearchSite; label: string }> = [
  { value: "grailed", label: "Grailed" },
  { value: "ebay", label: "eBay" },
  { value: "ssense", label: "SSENSE" },
  { value: "end", label: "END." },
];

export const DEPARTMENTS: ReadonlyArray<{ value: Department; label: string }> = [
  { value: "men", label: "Men" },
  { value: "women", label: "Women" },
];

/** Which of a site's stores a search runs on. The first is the default. */
export const SEARCH_DOMAINS: Record<SearchSite, readonly string[]> = {
  ebay: ["ebay.ca", "ebay.com", "ebay.co.uk", "ebay.com.au", "ebay.ie", "ebay.de", "ebay.fr", "ebay.it", "ebay.es"],
  grailed: ["grailed.com"],
  ssense: ["ssense.com"],
  end: ["endclothing.com"],
};

const EBAY_CURRENCY: Record<string, string> = {
  "ebay.com": "USD",
  "ebay.ca": "CAD",
  "ebay.co.uk": "GBP",
  "ebay.com.au": "AUD",
};

const COUNTRY_CURRENCY: Record<string, string> = { CA: "CAD", US: "USD", GB: "GBP", AU: "AUD" };

export interface SearchSpec {
  marketplace: SearchSite;
  domain: string;
  department: Department | null;
  query: string;
}

export function isSearchSite(value: string): value is SearchSite {
  return SEARCH_SITES.some((s) => s.value === value);
}

export function searchSiteLabel(site: string): string {
  return SEARCH_SITES.find((s) => s.value === site)?.label ?? site;
}

/** The search results page, newest first where the site allows choosing. `country` picks SSENSE's store. */
export function searchUrl(spec: SearchSpec, country: string): string {
  const q = spec.query.trim();
  switch (spec.marketplace) {
    case "ebay":
      return `https://www.${spec.domain}/sch/i.html?${new URLSearchParams({ _nkw: q, _sop: "10" })}`;
    case "grailed":
      return `https://www.grailed.com/shop?${new URLSearchParams({ query: q })}`;
    case "ssense":
      return `https://www.ssense.com/en-${country.toLowerCase()}/${spec.department ?? "men"}?${new URLSearchParams({ q })}`;
    case "end":
      return `https://www.endclothing.com/search?${new URLSearchParams({ q })}`;
  }
}

/** The currency a bare "$" means on this search's results. */
export function searchCurrency(spec: Pick<SearchSpec, "marketplace" | "domain">, country: string): string {
  if (spec.marketplace === "ebay") return EBAY_CURRENCY[spec.domain] ?? "EUR";
  if (spec.marketplace === "grailed") return "USD";
  return COUNTRY_CURRENCY[country] ?? "USD";
}
