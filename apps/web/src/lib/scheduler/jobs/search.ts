import "server-only";
import type { GarmentCategory } from "@/lib/fit/types";
import { scrapeCountry } from "@/lib/listings/firecrawl";
import { importForUser, scrapeAndRecord, type Admin } from "@/lib/listings/import";
import { GARMENT_CATEGORIES } from "@/lib/passport/fields";
import {
  SEARCH_BLOCKED_HOURS,
  SEARCH_CACHE_MS,
  SEARCH_MAX_FAILURES,
  SEARCH_NOTIFY_MAX,
} from "@/lib/searches/constants";
import { matchesSearch, pickFullReads, type SearchFilters } from "@/lib/searches/pick";
import { readSearchResults } from "@/lib/searches/results";
import { isSearchSite, searchCurrency, searchUrl, type Department } from "@/lib/searches/sites";
import type { Database } from "@/lib/supabase/types";
import type { CreditBudget } from "../budget";

/**
 * One saved search's run, without the user's session (secret-key client):
 *
 * 1. Firecrawl fetches the search page (one credit).
 * 2. The results that pass the search's filters are stored (`search_results`); ones seen
 *    before just get their price and "last seen" refreshed.
 * 3. The best new hits (at most SEARCH_FULL_READS_PER_RUN) are read in full through the
 *    normal import, as the user's `search` import, so they get a real prediction.
 * 4. New hits get a notification, except on a search's first run, which only sets the
 *    baseline.
 *
 * Nothing here reads body data. Logs carry the search id and outcome only.
 */

export type SavedSearchRow = Database["public"]["Tables"]["saved_searches"]["Row"];

export type JobOutcome = "done" | "failed" | "released";

const HOUR_MS = 3600 * 1000;

async function release(admin: Admin, id: string) {
  await admin.from("saved_searches").update({ claimed_until: null }).eq("id", id);
}

export async function releaseSearch(admin: Admin, search: SavedSearchRow): Promise<void> {
  await release(admin, search.id);
}

function filtersOf(search: SavedSearchRow): SearchFilters {
  const category = GARMENT_CATEGORIES.find((c) => c.value === search.category)?.value ?? null;
  return { category: category as GarmentCategory | null, sizeLabels: search.size_labels, maxPrice: search.max_price };
}

export async function runSearchJob(admin: Admin, search: SavedSearchRow, budget: CreditBudget): Promise<JobOutcome> {
  if (!isSearchSite(search.marketplace)) {
    await admin.from("saved_searches").update({ last_status: "unsupported", claimed_until: null }).eq("id", search.id);
    return "failed";
  }
  if (!(await budget.take())) {
    await release(admin, search.id);
    return "released";
  }

  const country = scrapeCountry();
  const spec = { marketplace: search.marketplace, domain: search.domain, department: search.department as Department | null, query: search.query };
  const page = await scrapeAndRecord(admin, "search", search.marketplace, searchUrl(spec, country), {
    localised: true,
    fullPage: true,
    maxAgeMs: SEARCH_CACHE_MS,
  });
  budget.settle(1, page.credits);
  const now = new Date();

  if (!page.ok) {
    // Off, or Firecrawl busy: not the search's fault, so try again next run.
    if (page.error === "disabled" || page.error === "busy") {
      await release(admin, search.id);
      return "released";
    }
    const failures = search.fail_count + 1;
    const blocked = page.error === "blocked";
    await admin
      .from("saved_searches")
      .update({
        last_run_at: now.toISOString(),
        last_status: blocked ? "blocked" : "failed",
        fail_count: failures,
        blocked_until: blocked ? new Date(now.getTime() + SEARCH_BLOCKED_HOURS * HOUR_MS).toISOString() : null,
        enabled: failures < SEARCH_MAX_FAILURES,
        claimed_until: null,
      })
      .eq("id", search.id);
    console.warn("Saved search failed", search.id, page.error);
    return "failed";
  }

  const filters = filtersOf(search);
  const cards = readSearchResults(search.marketplace, page.markdown, searchCurrency(spec, country));
  const kept = cards.filter((c) => matchesSearch(c, filters));

  const { data: before } = await admin.from("search_results").select("canonical_url").eq("saved_search_id", search.id);
  const known = new Set((before ?? []).map((r) => r.canonical_url));
  const fresh = kept.filter((c) => !known.has(c.canonicalUrl));

  const stored = kept.length
    ? await admin
        .from("search_results")
        .upsert(
          kept.map((c) => ({
            saved_search_id: search.id,
            user_id: search.user_id,
            marketplace: search.marketplace,
            canonical_url: c.canonicalUrl,
            title: c.title,
            price: c.price,
            currency: c.price !== null ? c.currency : null,
            size_label: c.sizeLabel,
            sizes: c.sizes,
            image_url: c.imageUrl,
            last_seen_at: now.toISOString(),
          })),
          { onConflict: "saved_search_id,canonical_url" },
        )
        .select("id, canonical_url")
    : { data: [], error: null };
  if (stored.error) throw new Error(`couldn't store results: ${stored.error.message}`);
  const idOf = new Map((stored.data ?? []).map((r) => [r.canonical_url, r.id]));

  for (const pick of pickFullReads(fresh, filters)) {
    if (!(await budget.take())) break;
    const read = await importForUser(admin, search.user_id, search.marketplace, pick.canonicalUrl, "search");
    budget.settle(1, read.credits);
    const resultId = idOf.get(pick.canonicalUrl);
    if (read.ok && read.listingId && resultId) {
      await admin.from("search_results").update({ listing_id: read.listingId }).eq("id", resultId);
    }
  }

  if (search.last_run_at !== null && fresh.length > 0) {
    const notes = fresh
      .slice(0, SEARCH_NOTIFY_MAX)
      .flatMap((c) => (idOf.has(c.canonicalUrl) ? [{ user_id: search.user_id, kind: "new_hit", search_result_id: idOf.get(c.canonicalUrl)! }] : []));
    const noted = await admin.from("notifications").insert(notes);
    if (noted.error) console.error("Saved search: couldn't record notifications", search.id, noted.error.message);
  }

  await admin
    .from("saved_searches")
    .update({
      last_run_at: now.toISOString(),
      last_status: cards.length === 0 ? "empty" : "ok",
      last_result_count: kept.length,
      fail_count: 0,
      blocked_until: null,
      claimed_until: null,
    })
    .eq("id", search.id);
  return "done";
}
