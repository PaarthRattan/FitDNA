import type { GarmentCategory } from "@/lib/fit/types";
import { GARMENT_CATEGORIES } from "@/lib/passport/fields";
import { oneOf, text, type FieldErrors, type Parsed } from "@/lib/passport/parse";
import { SEARCH_DEFAULT_INTERVAL, SEARCH_INTERVALS, type SearchInterval } from "./constants";
import { DEPARTMENTS, SEARCH_DOMAINS, SEARCH_SITES, type Department, type SearchSite } from "./sites";

/** The saved-search form. Pure and tested; the action stores what it returns. */

export const SEARCH_QUERY_MAX = 100;
export const SEARCH_MAX_PRICE = 100_000;

/** Sizes offered as checkboxes. A search may also leave sizes open. */
export const SEARCH_SIZE_OPTIONS = ["XS", "S", "M", "L", "XL", "XXL"] as const;

export const SAVED_SEARCH_FIELDS = ["id", "marketplace", "domain", "department", "query", "category", "sizes", "maxPrice", "interval"] as const;

export interface SavedSearchInput {
  marketplace: SearchSite;
  domain: string;
  department: Department | null;
  query: string;
  category: GarmentCategory | null;
  sizeLabels: string[];
  maxPrice: number | null;
  intervalHours: SearchInterval;
}

export function parseSavedSearchForm(fd: FormData): Parsed<SavedSearchInput> {
  const errors: FieldErrors = {};

  const marketplace = oneOf(text(fd, "marketplace"), SEARCH_SITES);
  if (!marketplace) errors.marketplace = "Choose a site to search.";

  // Only eBay has several stores to choose from; the others have one.
  const domains = marketplace ? SEARCH_DOMAINS[marketplace] : [];
  const domain = marketplace === "ebay" ? text(fd, "domain") || domains[0] : (domains[0] ?? "");
  if (marketplace && !domains.includes(domain)) errors.domain = "Choose one of eBay's stores.";

  const department = oneOf(text(fd, "department"), DEPARTMENTS);
  if (marketplace === "ssense" && !department) errors.department = "SSENSE searches men's or women's: choose one.";

  const query = text(fd, "query").replace(/\s+/g, " ");
  if (!query) errors.query = "Type what to search for, such as “arc'teryx beta jacket”.";
  else if (query.length > SEARCH_QUERY_MAX) errors.query = `Keep the search under ${SEARCH_QUERY_MAX} characters.`;

  const rawCategory = text(fd, "category");
  const category = rawCategory ? oneOf(rawCategory, GARMENT_CATEGORIES) : null;
  if (rawCategory && !category) errors.category = "Choose a kind of garment, or any.";

  const sizeLabels = fd
    .getAll("sizes")
    .filter((v): v is string => typeof v === "string")
    .filter((v) => (SEARCH_SIZE_OPTIONS as readonly string[]).includes(v));

  const rawPrice = text(fd, "maxPrice").replace(/[$,\s]/g, "");
  let maxPrice: number | null = null;
  if (rawPrice) {
    const n = Number(rawPrice);
    if (!/^\d+(\.\d{1,2})?$/.test(rawPrice) || !(n > 0) || n > SEARCH_MAX_PRICE) errors.maxPrice = "Enter a price, such as 250, or leave it empty.";
    else maxPrice = n;
  }

  const rawInterval = Number(text(fd, "interval") || SEARCH_DEFAULT_INTERVAL);
  const intervalHours = SEARCH_INTERVALS.find((h) => h === rawInterval);
  if (!intervalHours) errors.interval = "Choose how often to check.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      marketplace: marketplace!,
      domain,
      department: marketplace === "ssense" ? department : null,
      query,
      category,
      sizeLabels: [...new Set(sizeLabels)],
      maxPrice,
      intervalHours: intervalHours!,
    },
  };
}
