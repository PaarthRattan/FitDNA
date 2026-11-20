import "server-only";
import { createHash } from "node:crypto";
import { aiEnabled, chatJson, modelFor } from "@/lib/ai/client";
import { runOnce } from "@/lib/ai/runs";
import {
  LISTING_TEXT_MAX_TOKENS,
  LISTING_TEXT_PROMPT_VERSION,
  LISTING_TEXT_SYSTEM,
  LISTING_TEXT_TASK,
  aiConfidence,
  crossCheck,
  listingTextUserMessage,
  prepareListingText,
  validateListingText,
} from "@/lib/ai/tasks/listing-text";
import { createAdminClient } from "@/lib/supabase/admin";
import { IMPORT_AI_START_BY_MS, IMPORT_PHOTOS_START_BY_MS, LISTING_CACHE_HOURS, LISTING_RETENTION_DAYS } from "./constants";
import { EXTRACTOR_VERSION, extractionConfidence, type ListingCategory, type ListingExtraction } from "./extract-measurements";
import { scrapeListing, type ScrapeOptions, type ScrapeResult } from "./firecrawl";
import { pageVerdict, readListingPage } from "./page";
import { readListingPhotos } from "./photos";
import { storedGuide } from "./retail";
import { storedSizes } from "./sizes";
import type { ImportError } from "./status";
import { marketplaceKind, type Marketplace } from "./url";

/**
 * Runs one listing import, after the request that started it has been answered
 * (see `after()` in src/app/listings/actions.ts), or from a scheduled saved search.
 * Uses the secret-key client, because listings are shared rows no user may write; the
 * caller has already checked the user and their cap.
 *
 * The page text is processed in memory and never stored: only the extracted fields,
 * a hash of the text, and the page's title, price and image URLs are kept (plus, for
 * retail pages, sizes with stock and the brand's body size guide). When the regex
 * pass reads fewer than four measurements, the text (and only the text) is also read
 * by an AI model; see src/lib/ai/tasks/listing-text.ts. When the text gives no
 * measurements at all, the listing's photos are read too (photos.ts). Retail pages
 * skip both: they don't carry garment measurements (page.ts).
 *
 * A link to any other shop is kept only if its page turns out to be a product, and
 * the product clothing (`pageVerdict`). Otherwise the import fails with `not_product` or
 * `not_clothing`, nothing from the page is stored, and the bare link is deleted the
 * next night (REJECTED_RETENTION_HOURS).
 */

export type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

const HOUR_MS = 3600 * 1000;

export function isFresh(fetchedAt: string | null, now = Date.now()): boolean {
  return fetchedAt !== null && now - Date.parse(fetchedAt) < LISTING_CACHE_HOURS * HOUR_MS;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export type ScrapeKind = "import" | "search" | "listing" | "restock";

/**
 * Scrapes through Firecrawl and records the call in the credit ledger (`scrape_runs`),
 * which the scheduler's monthly budget reads. Only the kind, site, outcome and credits
 * are recorded: no URL and no user.
 */
export async function scrapeAndRecord(
  admin: Admin,
  kind: ScrapeKind,
  marketplace: Marketplace,
  url: string,
  options: ScrapeOptions = {},
): Promise<ScrapeResult> {
  const started = Date.now();
  const result = await scrapeListing(url, options);
  if (result.ok || result.error !== "disabled") {
    const logged = await admin.from("scrape_runs").insert({
      kind,
      marketplace,
      status: result.ok ? "ok" : result.error,
      credits: result.credits,
      ms: Date.now() - started,
    });
    if (logged.error) console.error("Couldn't record a scrape in the ledger", logged.error.message);
  }
  return result;
}

/**
 * How a listing page is fetched. Known retailers: the shopper's country (they pick the
 * store and currency by location) and the whole page (size guides sit in drawers).
 * Other shops: the shopper's country, main content only (their navigation and footers
 * would only add noise to the text).
 */
export function listingScrapeOptions(marketplace: Marketplace): ScrapeOptions {
  if (marketplace === "other") return { localised: true };
  return marketplaceKind(marketplace) === "retail" ? { localised: true, fullPage: true } : {};
}

/** A link that turned out not to be a clothing product is kept only this long (the next nightly purge). */
const REJECTED_RETENTION_HOURS = 24;

async function finish(admin: Admin, importId: string, error: ImportError | null) {
  const { error: dbError } = await admin
    .from("listing_imports")
    .update(error ? { status: "failed", error_code: error } : { status: "done", error_code: null })
    .eq("id", importId);
  if (dbError) console.error("Listing import: couldn't record the outcome", importId, dbError.message);
}

/**
 * Runs one import and returns the Firecrawl credits it used (0 when the listing was
 * read recently enough to reuse). `kind` is how the ledger records the scrape: a pasted
 * link, or a scheduled search reading a hit in full.
 */
export async function runImport(importId: string, kind: ScrapeKind = "import"): Promise<number> {
  const admin = createAdminClient();
  if (!admin) return 0;
  const used = { credits: 0 };
  try {
    await importListing(admin, importId, kind, used);
  } catch (error) {
    console.error("Listing import failed", importId, error instanceof Error ? error.message : error);
    await finish(admin, importId, "failed");
  }
  return used.credits;
}

/**
 * Imports a listing for a user without their session, for a scheduled saved search:
 * creates the shared listing row if needed and the user's import (`origin`), unless
 * they already have one that worked, then reads the page. Returns the listing, whether
 * the read worked, and the credits it used.
 */
export async function importForUser(
  admin: Admin,
  userId: string,
  marketplace: Marketplace,
  canonicalUrl: string,
  origin: "search" | "extension",
): Promise<{ listingId: string | null; ok: boolean; credits: number }> {
  const created = await admin.from("listings").upsert({ marketplace, canonical_url: canonicalUrl }, { onConflict: "canonical_url", ignoreDuplicates: true });
  const listing = created.error ? null : (await admin.from("listings").select("id").eq("canonical_url", canonicalUrl).single()).data;
  if (!listing) return { listingId: null, ok: false, credits: 0 };

  const { data: previous } = await admin
    .from("listing_imports")
    .select("id, status")
    .eq("user_id", userId)
    .eq("listing_id", listing.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (previous?.status === "done") return { listingId: listing.id, ok: true, credits: 0 };

  const job = await admin.from("listing_imports").insert({ user_id: userId, listing_id: listing.id, origin }).select("id").single();
  if (job.error) return { listingId: listing.id, ok: false, credits: 0 };
  const credits = await runImport(job.data.id, "listing");
  const { data: outcome } = await admin.from("listing_imports").select("status").eq("id", job.data.id).single();
  return { listingId: listing.id, ok: outcome?.status === "done", credits };
}

/**
 * The AI reading, when the regex pass missed something. Skipped when the page is
 * unchanged since the last AI reading, and an identical input is never sent twice
 * (`runOnce`). Any failure just means no AI reading: the regex one and the manual
 * form still work.
 *
 * `categoryOnly`: a retail-style page whose type of garment the page didn't settle.
 * Only the category is kept; measurements the model read from shop text (model
 * statements, body size guides) are dropped.
 */
async function readWithAi(
  admin: Admin,
  listingId: string,
  hash: string,
  input: { title: string | null; markdown: string; description: string | null },
  regex: ListingExtraction,
  categoryOnly = false,
): Promise<{ sizeLabel: string | null; condition: ListingExtraction["condition"]; measured: number; category: ListingCategory | null } | null> {
  if (!aiEnabled() || (!categoryOnly && Object.keys(regex.measurements).length >= 4)) return null;
  const model = modelFor("text");
  const version = `${model}:${LISTING_TEXT_PROMPT_VERSION}`;
  const { data: previous } = await admin
    .from("listing_extractions")
    .select("content_hash, extractor_version")
    .eq("listing_id", listingId)
    .eq("source", "ai_text")
    .maybeSingle();
  if (previous?.content_hash === hash && previous.extractor_version === version) return null;

  const text = prepareListingText(input);
  const run = await runOnce(admin, { task: LISTING_TEXT_TASK, model, promptVersion: LISTING_TEXT_PROMPT_VERSION, input: text }, () =>
    chatJson({ tier: "text", system: LISTING_TEXT_SYSTEM, user: listingTextUserMessage(text), maxTokens: LISTING_TEXT_MAX_TOKENS }),
  );
  if (!run.ok) return null;

  const read = validateListingText(run.output, text);
  const { kept, disagreements } = categoryOnly ? { kept: {}, disagreements: [] } : crossCheck(read.measurements, regex.measurements);
  const saved = await admin.from("listing_extractions").upsert(
    {
      listing_id: listingId,
      source: "ai_text",
      fields: JSON.parse(
        JSON.stringify({
          measurements: kept,
          conflicting: [],
          category: read.category,
          sizeLabel: read.sizeLabel,
          condition: read.condition,
          rejected: read.rejected,
          disagreements,
        }),
      ),
      confidence: aiConfidence(kept),
      extractor_version: version,
      content_hash: hash,
    },
    { onConflict: "listing_id,source" },
  );
  if (saved.error) console.error("Listing import: couldn't save the AI reading", listingId, saved.error.message);
  return {
    sizeLabel: categoryOnly ? null : read.sizeLabel,
    condition: read.condition,
    measured: Object.keys(kept).length,
    category: read.category,
  };
}

/** Not a clothing product: record why, keep nothing from the page, and let the bare link go soon. */
async function reject(admin: Admin, importId: string, listingId: string, why: "not_product" | "not_clothing") {
  const until = new Date(Date.now() + REJECTED_RETENTION_HOURS * 3600 * 1000).toISOString();
  // Only a link nobody has imported successfully: never shortens a real listing's life.
  await admin.from("listings").update({ retention_until: until }).eq("id", listingId).is("fetched_at", null);
  await finish(admin, importId, why);
}

async function importListing(admin: Admin, importId: string, kind: ScrapeKind, used: { credits: number }) {
  const started = Date.now();
  const { data: job, error } = await admin
    .from("listing_imports")
    .select("id, listing_id, listings (id, marketplace, canonical_url, title, fetched_at, content_hash)")
    .eq("id", importId)
    .single();
  if (error || !job?.listings) throw new Error(`import not found: ${error?.message ?? "no listing"}`);
  const listing = job.listings;
  const marketplace = listing.marketplace as Marketplace;

  // Fetched recently, by this user or anyone: reuse it rather than spend a credit.
  if (isFresh(listing.fetched_at)) return finish(admin, importId, null);

  await admin.from("listing_imports").update({ status: "fetching" }).eq("id", importId);
  const page = await scrapeAndRecord(admin, kind, marketplace, listing.canonical_url, listingScrapeOptions(marketplace));
  used.credits += page.credits;
  if (!page.ok) return finish(admin, importId, page.error);

  const reading = readListingPage({
    marketplace,
    canonicalUrl: listing.canonical_url,
    fallbackTitle: listing.title,
    markdown: page.markdown,
    metadata: page.metadata,
    images: page.images,
    rawHtml: page.rawHtml,
  });
  const { facts, extraction, photos, retail } = reading;
  const title = facts.title;
  const hash = sha256(reading.hashInput);
  if (pageVerdict(reading) === "not_product") return reject(admin, importId, listing.id, "not_product");

  const aiInput = { title, ...reading.text };
  const inTime = Date.now() - started < IMPORT_AI_START_BY_MS;
  const ai = !inTime
    ? null
    : !retail
      ? await readWithAi(admin, listing.id, hash, aiInput, extraction)
      : reading.signals && !extraction.category
        ? await readWithAi(admin, listing.id, hash, aiInput, extraction, true)
        : null;
  const verdict = pageVerdict(reading, ai?.category ?? null);
  if (verdict !== "ok") return reject(admin, importId, listing.id, verdict);
  const now = new Date();

  const updated = await admin
    .from("listings")
    .update({
      title,
      price: facts.price,
      currency: facts.currency,
      size_label: extraction.sizeLabel ?? ai?.sizeLabel ?? null,
      condition: extraction.condition ?? facts.condition ?? ai?.condition ?? null,
      image_urls: photos,
      content_hash: hash,
      fetched_at: now.toISOString(),
      retention_until: new Date(now.getTime() + LISTING_RETENTION_DAYS * 24 * HOUR_MS).toISOString(),
      ...(retail && {
        sizes: retail.sizes.length > 0 ? storedSizes(retail.sizes) : null,
        sizes_checked_at: now.toISOString(),
        size_guide: retail.guide ? storedGuide(retail.guide) : null,
      }),
    })
    .eq("id", listing.id);
  if (updated.error) throw new Error(`couldn't update the listing: ${updated.error.message}`);

  // Re-read only when the page or the extractor changed since the last read.
  const { data: previous } = await admin
    .from("listing_extractions")
    .select("content_hash, extractor_version")
    .eq("listing_id", listing.id)
    .eq("source", "seller")
    .maybeSingle();
  if (previous?.content_hash !== hash || previous?.extractor_version !== EXTRACTOR_VERSION) {
    const saved = await admin.from("listing_extractions").upsert(
      {
        listing_id: listing.id,
        source: "seller",
        fields: JSON.parse(JSON.stringify(extraction)),
        confidence: extractionConfidence(extraction),
        extractor_version: EXTRACTOR_VERSION,
        content_hash: hash,
      },
      { onConflict: "listing_id,source" },
    );
    if (saved.error) throw new Error(`couldn't save the extraction: ${saved.error.message}`);
  }

  // Nothing in the text at all: the photos may show a tape measure or a size chart.
  const fromText = Object.keys(extraction.measurements).length + (ai?.measured ?? 0);
  if (!retail && fromText === 0 && photos.length > 0 && Date.now() - started < IMPORT_PHOTOS_START_BY_MS) {
    const size = extraction.sizeLabel ?? ai?.sizeLabel ?? null;
    await readListingPhotos(admin, { id: listing.id, marketplace, title, size_label: size, image_urls: photos });
  }

  if (facts.price !== null && facts.currency !== null) {
    const observed = await admin
      .from("price_observations")
      .insert({ listing_id: listing.id, price: facts.price, currency: facts.currency });
    if (observed.error) console.error("Listing import: couldn't record the price", importId, observed.error.message);
  }

  await finish(admin, importId, null);
}
