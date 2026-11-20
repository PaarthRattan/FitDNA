import "server-only";
import { fitsMe } from "@/lib/fit/score";
import type { GarmentCategory } from "@/lib/fit/types";
import { scrapeCountry } from "@/lib/listings/firecrawl";
import { marketplaceLabel } from "@/lib/listings/url";
import { GARMENT_CATEGORIES } from "@/lib/passport/fields";
import { isUuid } from "@/lib/passport/parse";
import { scheduledScrapingEnabled } from "@/lib/scheduler/config";
import { estimateCard, type CardEstimate } from "@/lib/searches/estimate";
import { isSearchSite, searchSiteLabel, searchUrl, type Department } from "@/lib/searches/sites";
import { createClientAsUser } from "@/lib/supabase/as-user";
import type { Database } from "@/lib/supabase/types";
import { loadUserListings, type ListingSummary } from "./listings";
import { check, signedIn } from "./query";

/**
 * Reads for saved searches and /recommended. Every query filters by the user's id on
 * top of row-level security. Fits for results are computed here, on read, with the
 * user's own session; the scheduler that finds them never reads body data.
 */

type SearchRow = Database["public"]["Tables"]["saved_searches"]["Row"];

export interface SavedSearchView {
  id: string;
  marketplace: string;
  siteLabel: string;
  domain: string;
  department: Department | null;
  query: string;
  category: GarmentCategory | null;
  sizeLabels: string[];
  maxPrice: number | null;
  intervalHours: number;
  enabled: boolean;
  lastRunAt: string | null;
  lastStatus: string | null;
  lastResultCount: number | null;
  blockedUntil: string | null;
  failCount: number;
  /** Results kept and not hidden, and how many of them are new since the user last looked. */
  results: number;
  unseen: number;
  /** The same search on the site itself. */
  openUrl: string | null;
}

const asCategory = (v: string | null) => (GARMENT_CATEGORIES.find((c) => c.value === v)?.value ?? null) as GarmentCategory | null;
const asDepartment = (v: string | null) => (v === "men" || v === "women" ? v : null);

function view(row: SearchRow, results: number, unseen: number): SavedSearchView {
  const department = asDepartment(row.department);
  return {
    id: row.id,
    marketplace: row.marketplace,
    siteLabel: searchSiteLabel(row.marketplace),
    domain: row.domain,
    department,
    query: row.query,
    category: asCategory(row.category),
    sizeLabels: row.size_labels,
    maxPrice: row.max_price,
    intervalHours: row.interval_hours,
    enabled: row.enabled,
    lastRunAt: row.last_run_at,
    lastStatus: row.last_status,
    lastResultCount: row.last_result_count,
    blockedUntil: row.blocked_until,
    failCount: row.fail_count,
    results,
    unseen,
    openUrl: isSearchSite(row.marketplace)
      ? searchUrl({ marketplace: row.marketplace, domain: row.domain, department, query: row.query }, scrapeCountry())
      : null,
  };
}

export interface SavedSearches {
  searches: SavedSearchView[];
  /** Whether the scheduler is switched on in this deployment. */
  running: boolean;
}

export async function loadSavedSearches(): Promise<SavedSearches> {
  const { user, supabase } = await signedIn("/searches");
  const [searches, results, notes] = await Promise.all([
    supabase.from("saved_searches").select("*").eq("user_id", user.id).order("created_at"),
    supabase.from("search_results").select("saved_search_id").eq("user_id", user.id).eq("hidden", false),
    supabase
      .from("notifications")
      .select("search_results (saved_search_id)")
      .eq("user_id", user.id)
      .eq("kind", "new_hit")
      .is("seen_at", null),
  ]);
  const count = (ids: string[]) => ids.reduce((m, id) => m.set(id, (m.get(id) ?? 0) + 1), new Map<string, number>());
  const resultCounts = count(check(results, "search results").map((r) => r.saved_search_id));
  const unseenCounts = count(check(notes, "notifications").flatMap((n) => (n.search_results ? [n.search_results.saved_search_id] : [])));
  return {
    searches: check(searches, "saved searches").map((r) => view(r, resultCounts.get(r.id) ?? 0, unseenCounts.get(r.id) ?? 0)),
    running: scheduledScrapingEnabled(),
  };
}

export async function loadSavedSearch(id: string): Promise<SavedSearchView | null> {
  if (!isUuid(id)) return null;
  const { user, supabase } = await signedIn("/searches");
  const row = check(await supabase.from("saved_searches").select("*").eq("id", id).eq("user_id", user.id).limit(1), "the saved search")[0];
  return row ? view(row, 0, 0) : null;
}

// ---------------------------------------------------------------------------
// /recommended
// ---------------------------------------------------------------------------

export interface RecommendedHit {
  id: string;
  query: string;
  siteLabel: string;
  url: string;
  title: string | null;
  price: number | null;
  currency: string | null;
  sizeLabel: string | null;
  sizes: string[];
  firstSeenAt: string;
  isNew: boolean;
  /** Read in full: the real listing and prediction. */
  listing: ListingSummary | null;
  /** Not read yet: a rough fit from typical measurements for the size. */
  estimate: CardEstimate | null;
}

export interface Restock {
  id: string;
  listing: ListingSummary | null;
  size: string;
  at: string;
  isNew: boolean;
}

export interface Recommended {
  /** Search results, newest first, except those predicted tight or oversized. */
  hits: RecommendedHit[];
  /** Results predicted tight or oversized, kept out of the way. */
  hidden: number;
  /** The user's listings that fit, from any source, best first. */
  fitting: ListingSummary[];
  restocks: Restock[];
  /** Notifications to mark as seen once the page has been shown. */
  unseenIds: string[];
}

const MAX_HITS = 60;

export async function loadRecommended(): Promise<Recommended> {
  const { user, supabase } = await signedIn("/recommended");
  const [{ listings, context }, results, notes] = await Promise.all([
    loadUserListings(),
    supabase
      .from("search_results")
      .select("id, canonical_url, title, price, currency, size_label, sizes, listing_id, first_seen_at, saved_searches (query, marketplace, category)")
      .eq("user_id", user.id)
      .eq("hidden", false)
      .order("first_seen_at", { ascending: false })
      .limit(MAX_HITS),
    supabase
      .from("notifications")
      .select("id, kind, search_result_id, listing_id, size_label, created_at, seen_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  const byId = new Map(listings.map((l) => [l.id, l]));
  const noteRows = check(notes, "notifications");
  const newResults = new Set(noteRows.filter((n) => n.kind === "new_hit" && !n.seen_at).map((n) => n.search_result_id));

  const all: RecommendedHit[] = check(results, "search results").map((r) => {
    const listing = r.listing_id ? (byId.get(r.listing_id) ?? null) : null;
    const card = {
      canonicalUrl: r.canonical_url,
      title: r.title,
      price: r.price,
      currency: r.currency,
      sizeLabel: r.size_label,
      sizes: r.sizes,
      imageUrl: null,
    };
    return {
      id: r.id,
      query: r.saved_searches?.query ?? "",
      siteLabel: marketplaceLabel(r.saved_searches?.marketplace ?? ""),
      url: r.canonical_url,
      title: r.title,
      price: r.price,
      currency: r.currency,
      sizeLabel: r.size_label,
      sizes: r.sizes,
      firstSeenAt: r.first_seen_at,
      isNew: newResults.has(r.id),
      listing,
      estimate: listing ? null : estimateCard(card, asCategory(r.saved_searches?.category ?? null), context),
    };
  });
  // Hide only what's predicted not to fit (tight or oversized). Low confidence alone
  // isn't a reason: with just a chest measurement, every score is modest.
  const zoneOf = (h: RecommendedHit) => h.listing?.fit?.prediction?.overall ?? h.estimate?.overall ?? null;
  const hits = all.filter((h) => !["tight", "oversized"].includes(zoneOf(h) ?? ""));

  const fitting = listings
    .filter((l) => l.fit?.prediction && fitsMe(l.fit.prediction.overall, l.fit.score?.score ?? null))
    .filter((l) => !l.retail || l.retail.recommendation?.inStock !== false)
    .sort((a, b) => (b.fit?.score?.score ?? 0) - (a.fit?.score?.score ?? 0));

  const restocks: Restock[] = noteRows
    .filter((n) => n.kind === "restock" && n.listing_id && n.size_label)
    .map((n) => ({ id: n.id, listing: byId.get(n.listing_id!) ?? null, size: n.size_label!, at: n.created_at, isNew: !n.seen_at }));

  return {
    hits,
    hidden: all.length - hits.length,
    fitting,
    restocks,
    unseenIds: noteRows.filter((n) => !n.seen_at).map((n) => n.id),
  };
}

/**
 * A callback that marks notifications seen, for `after()` once /recommended has shown
 * them. A page's `after()` can't read cookies, so the user's access token is read now
 * (they're already verified by `signedIn`) and the write goes through
 * `createClientAsUser`, with row-level security as that user.
 */
export async function notificationsSeenLater(ids: string[]): Promise<() => Promise<void>> {
  if (ids.length === 0) return async () => {};
  const { user, supabase } = await signedIn("/recommended");
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  if (!token) return async () => {};
  return async () => {
    const asUser = createClientAsUser(token);
    if (!asUser) return;
    const { error } = await asUser.from("notifications").update({ seen_at: new Date().toISOString() }).eq("user_id", user.id).in("id", ids);
    if (error) console.error("Couldn't mark notifications seen", error.message);
  };
}
