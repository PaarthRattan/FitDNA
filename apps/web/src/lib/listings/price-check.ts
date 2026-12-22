import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import {
  LISTING_RETENTION_DAYS,
  PRICE_CHECK_BATCH,
  PRICE_CHECK_CONCURRENCY,
  PRICE_CHECK_EVERY_HOURS,
  PRICE_CHECK_START_BY_MS,
  PRICE_HISTORY_DAYS,
} from "./constants";
import { firecrawlEnabled, scrapeListing } from "./firecrawl";
import { readPageFacts } from "./metadata";

/**
 * The daily price check, run by /api/cron/prices. Re-reads only listings someone is
 * watching, each at most once a day however many people watch it: pages users pasted
 * and asked about, never search results. Only the price is taken; the title,
 * measurements and photos stay as they were imported.
 */

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Off unless PRICE_CHECK_ENABLED is exactly "true" and Firecrawl is on: it spends credits without anyone clicking. */
export function priceCheckEnabled(): boolean {
  return process.env.PRICE_CHECK_ENABLED === "true" && firecrawlEnabled();
}

export interface PriceCheckResult {
  due: number;
  priced: number;
  /** The page loaded but had no price we could read. */
  unpriced: number;
  gone: number;
  failed: number;
}

type Outcome = Exclude<keyof PriceCheckResult, "due"> | "skipped";

export async function checkPrices(admin: Admin): Promise<PriceCheckResult> {
  const started = Date.now();
  const cutoff = new Date(started - PRICE_CHECK_EVERY_HOURS * HOUR_MS).toISOString();
  const { data, error } = await admin
    .from("listings")
    .select("id, canonical_url, price_alerts!inner (started_at)")
    .gte("price_alerts.started_at", new Date(started - PRICE_HISTORY_DAYS * DAY_MS).toISOString())
    .eq("is_demo", false)
    .is("gone_at", null)
    .or(`price_checked_at.is.null,price_checked_at.lt.${cutoff}`)
    .order("price_checked_at", { ascending: true, nullsFirst: true })
    .limit(PRICE_CHECK_BATCH);
  if (error) throw new Error(`couldn't list the watched listings: ${error.message}`);

  const result: PriceCheckResult = { due: data.length, priced: 0, unpriced: 0, gone: 0, failed: 0 };
  const queue = [...data];
  const worker = async () => {
    while (queue.length > 0 && Date.now() - started < PRICE_CHECK_START_BY_MS) {
      const listing = queue.shift()!;
      const outcome = await checkOne(admin, listing, cutoff).catch((e): Outcome => {
        console.error("Price check failed", listing.id, e instanceof Error ? e.message : e);
        return "failed";
      });
      if (outcome !== "skipped") result[outcome] += 1;
    }
  };
  await Promise.all(Array.from({ length: PRICE_CHECK_CONCURRENCY }, worker));
  return result;
}

async function checkOne(admin: Admin, listing: { id: string; canonical_url: string }, cutoff: string): Promise<Outcome> {
  // Claimed before the page is read, so a schedule that fires twice can't pay for it
  // twice, and a page that always fails goes to the back of the queue.
  const claimed = await admin
    .from("listings")
    // Counted, not selected back: PostgREST rejects `or` filters on a column an update doesn't return.
    .update({ price_checked_at: new Date().toISOString() }, { count: "exact" })
    .eq("id", listing.id)
    .or(`price_checked_at.is.null,price_checked_at.lt.${cutoff}`);
  if (claimed.error) throw new Error(claimed.error.message);
  if (!claimed.count) return "skipped";

  const page = await scrapeListing(listing.canonical_url, { fresh: true });
  if (!page.ok) {
    if (page.error !== "not_found") return "failed";
    const gone = await admin.from("listings").update({ gone_at: new Date().toISOString() }).eq("id", listing.id);
    if (gone.error) throw new Error(gone.error.message);
    return "gone";
  }

  const { price, currency } = readPageFacts(page.metadata, page.images);
  if (price === null || currency === null) return "unpriced";
  const updated = await admin
    .from("listings")
    .update({ price, currency, retention_until: new Date(Date.now() + LISTING_RETENTION_DAYS * DAY_MS).toISOString() })
    .eq("id", listing.id);
  if (updated.error) throw new Error(updated.error.message);
  const observed = await admin.from("price_observations").insert({ listing_id: listing.id, price, currency });
  if (observed.error) throw new Error(observed.error.message);
  return "priced";
}
