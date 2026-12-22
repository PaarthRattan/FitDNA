import "server-only";
import { LISTING_RETENTION_DAYS } from "@/lib/listings/constants";
import { listingScrapeOptions, scrapeAndRecord, type Admin } from "@/lib/listings/import";
import { readListingPage } from "@/lib/listings/page";
import { recordPrice } from "@/lib/listings/price-record";
import type { Marketplace } from "@/lib/listings/url";
import type { CreditBudget } from "../budget";
import { releaseRestock, type RestockTarget } from "./restock";
import type { JobOutcome } from "./search";

/**
 * Re-reads the price of a listing someone has a price alert on, once a day however many
 * people watch it. Only the price is taken; the title, measurements and photos stay as
 * they were imported. A page that no longer exists is marked gone and not checked again.
 */

const DAY_MS = 24 * 3600 * 1000;

async function finishCheck(
  admin: Admin,
  id: string,
  update: { price?: number; currency?: string | null; retention_until?: string; gone_at?: string } = {},
) {
  const { error } = await admin
    .from("listings")
    .update({ ...update, price_checked_at: new Date().toISOString(), restock_claimed_until: null })
    .eq("id", id);
  if (error) throw new Error(`couldn't update the listing: ${error.message}`);
}

export async function runPriceJob(admin: Admin, target: RestockTarget, budget: CreditBudget): Promise<JobOutcome> {
  if (!(await budget.take())) {
    await releaseRestock(admin, target);
    return "released";
  }
  const marketplace = target.marketplace as Marketplace;
  const page = await scrapeAndRecord(admin, "price", marketplace, target.canonical_url, { ...listingScrapeOptions(marketplace), maxAgeMs: 0 });
  budget.settle(1, page.credits);
  if (!page.ok) {
    if (page.error === "disabled" || page.error === "busy") {
      await releaseRestock(admin, target);
      return "released";
    }
    // Anything but "not found" is tried again tomorrow.
    await finishCheck(admin, target.id, page.error === "not_found" ? { gone_at: new Date().toISOString() } : {});
    return page.error === "not_found" ? "done" : "failed";
  }

  const { facts } = readListingPage({
    marketplace,
    canonicalUrl: target.canonical_url,
    fallbackTitle: null,
    markdown: page.markdown,
    metadata: page.metadata,
    images: page.images,
    rawHtml: page.rawHtml,
  });
  if (facts.price === null || facts.currency === null) {
    await finishCheck(admin, target.id);
    return "failed";
  }
  await finishCheck(admin, target.id, {
    price: facts.price,
    currency: facts.currency,
    retention_until: new Date(Date.now() + LISTING_RETENTION_DAYS * DAY_MS).toISOString(),
  });
  await recordPrice(admin, target.id, facts);
  return "done";
}
