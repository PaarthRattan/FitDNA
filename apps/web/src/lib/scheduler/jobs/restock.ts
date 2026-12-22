import "server-only";
import { listingScrapeOptions, scrapeAndRecord, type Admin } from "@/lib/listings/import";
import { readListingPage } from "@/lib/listings/page";
import { recordPrice } from "@/lib/listings/price-record";
import { readStoredSizes, sameSize, storedSizes, type RetailSize } from "@/lib/listings/sizes";
import type { Marketplace } from "@/lib/listings/url";
import type { CreditBudget } from "../budget";
import type { JobOutcome } from "./search";

/**
 * Re-reads a retail product's stock (SSENSE, END.) for everyone watching a size of it,
 * without their sessions (secret-key client). Each watcher chose their size in their
 * own request (`saved_listings.watch_size`, from their likely size), so no body data is
 * read here. A watcher is notified only when their size goes from sold out to in stock.
 * The price is on the same page, so it's recorded too and counts as a price check.
 */

export interface RestockTarget {
  id: string;
  marketplace: string;
  canonical_url: string;
}

async function finishCheck(admin: Admin, id: string, update: Record<string, unknown> = {}) {
  const now = new Date().toISOString();
  await admin
    .from("listings")
    .update({ ...update, sizes_checked_at: now, price_checked_at: now, restock_claimed_until: null })
    .eq("id", id);
}

export async function releaseRestock(admin: Admin, target: RestockTarget): Promise<void> {
  await admin.from("listings").update({ restock_claimed_until: null }).eq("id", target.id);
}

/** In stock, sold out, or not sold in that size at all (null). */
function stockOf(sizes: RetailSize[], label: string): boolean | null {
  return sizes.find((s) => sameSize(s.label, label))?.inStock ?? null;
}

export async function runRestockJob(admin: Admin, target: RestockTarget, budget: CreditBudget): Promise<JobOutcome> {
  if (!(await budget.take())) {
    await releaseRestock(admin, target);
    return "released";
  }
  const marketplace = target.marketplace as Marketplace;
  const { data: current } = await admin.from("listings").select("title, sizes").eq("id", target.id).single();
  const before = readStoredSizes(current?.sizes);

  // Today's page, not Firecrawl's cached copy, which could be from before the last check.
  const page = await scrapeAndRecord(admin, "restock", marketplace, target.canonical_url, { ...listingScrapeOptions(marketplace), maxAgeMs: 0 });
  budget.settle(1, page.credits);
  let after: RetailSize[];
  if (!page.ok) {
    if (page.error === "disabled" || page.error === "busy") {
      await releaseRestock(admin, target);
      return "released";
    }
    // Gone from the shop: every size is sold out. Anything else: try again next time.
    if (page.error !== "not_found") {
      await finishCheck(admin, target.id);
      return "failed";
    }
    after = before.map((s) => ({ ...s, inStock: false }));
    await finishCheck(admin, target.id, { sizes: after.length ? storedSizes(after) : null, gone_at: new Date().toISOString() });
  } else {
    const reading = readListingPage({
      marketplace,
      canonicalUrl: target.canonical_url,
      fallbackTitle: current?.title ?? null,
      markdown: page.markdown,
      metadata: page.metadata,
      images: page.images,
      rawHtml: page.rawHtml,
    });
    after = reading.retail?.sizes ?? [];
    await finishCheck(admin, target.id, {
      sizes: after.length ? storedSizes(after) : null,
      gone_at: null,
      ...(reading.facts.price !== null && { price: reading.facts.price, currency: reading.facts.currency }),
    });
    await recordPrice(admin, target.id, reading.facts);
  }

  const { data: watchers } = await admin
    .from("saved_listings")
    .select("user_id, watch_size, watch_in_stock")
    .eq("listing_id", target.id)
    .not("watch_size", "is", null);
  for (const w of watchers ?? []) {
    const size = w.watch_size!;
    const now = stockOf(after, size) ?? false;
    // A size watched since the last check has no recorded state yet: compare with the stored stock instead.
    const was = w.watch_in_stock ?? stockOf(before, size);
    if (was === false && now) {
      const noted = await admin.from("notifications").insert({ user_id: w.user_id, kind: "restock", listing_id: target.id, size_label: size });
      if (noted.error) console.error("Restock: couldn't record a notification", target.id, noted.error.message);
    }
    await admin.from("saved_listings").update({ watch_in_stock: now }).eq("user_id", w.user_id).eq("listing_id", target.id);
  }
  return "done";
}
