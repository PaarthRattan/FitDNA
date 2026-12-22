import "server-only";
import { DEFAULT_SCRAPE_COUNTRY, LISTING_CACHE_HOURS, MAX_PAGE_CHARS, MAX_RAW_HTML_CHARS, SCRAPE_TIMEOUT_MS } from "./constants";

/**
 * Fetches one page through Firecrawl's scrape API (v2), as markdown, the page's image
 * URLs and its raw HTML (for JSON-LD and size pickers): 1 credit per page, including
 * when Firecrawl needs its stealth proxy (checked 2026-11-19). Called with plain
 * `fetch`, so there's no SDK dependency. Only the page URL is sent, plus a country for
 * shops that choose the store by location; nothing about the user.
 *
 * Off unless both FIRECRAWL_ENABLED=true and FIRECRAWL_API_KEY are set, so CI and
 * local development never spend credits by accident. Nothing here runs at import
 * time.
 */

/** FIRECRAWL_API_URL points at a self-hosted Firecrawl (or a local stub in tests); defaults to the hosted API. */
function endpoint(): string {
  const base = process.env.FIRECRAWL_API_URL?.trim() || "https://api.firecrawl.dev";
  return `${base.replace(/\/+$/, "")}/v2/scrape`;
}

export type ScrapeError = "disabled" | "blocked" | "not_found" | "timeout" | "busy" | "failed";

export type ScrapeResult =
  | { ok: true; markdown: string; images: unknown; metadata: Record<string, unknown>; rawHtml: string | null; credits: number }
  | { ok: false; error: ScrapeError; credits: number };

export interface ScrapeOptions {
  /** Serve the page as a shopper in this country would see it (END. picks its store and currency this way). */
  localised?: boolean;
  /** How old a copy from Firecrawl's cache may be. Search results need a fresh page. */
  maxAgeMs?: number;
  /**
   * The whole page rather than Firecrawl's guess at the main content: search result
   * grids, and shops that keep the size guide in a drawer outside it.
   */
  fullPage?: boolean;
}

/** Two-letter country for localised scrapes: SCRAPE_COUNTRY, else Canada. */
export function scrapeCountry(): string {
  const value = process.env.SCRAPE_COUNTRY?.trim().toUpperCase();
  return value && /^[A-Z]{2}$/.test(value) ? value : DEFAULT_SCRAPE_COUNTRY;
}

/** Credits Firecrawl reports for a call; 1 when it doesn't say and the call reached it. */
function creditsOf(metadata: Record<string, unknown>): number {
  const n = metadata.creditsUsed;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 100 ? n : 1;
}

export function firecrawlEnabled(): boolean {
  return process.env.FIRECRAWL_ENABLED === "true" && Boolean(process.env.FIRECRAWL_API_KEY);
}

/** What the target site's own HTTP status means for us. */
export function siteStatusError(status: unknown): ScrapeError | null {
  if (typeof status !== "number") return null;
  if ((status >= 200 && status < 300) || status === 304) return null;
  if (status === 404 || status === 410) return "not_found";
  return "blocked";
}

/** What a Firecrawl API error status means for us. */
export function apiStatusError(status: number): ScrapeError {
  if (status === 408) return "timeout";
  if (status === 429) return "busy";
  return "failed";
}

export async function scrapeListing(url: string, options: ScrapeOptions = {}): Promise<ScrapeResult> {
  if (!firecrawlEnabled()) return { ok: false, error: "disabled", credits: 0 };

  let response: Response;
  try {
    response = await fetch(endpoint(), {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.FIRECRAWL_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        url,
        formats: ["markdown", "images", "rawHtml"],
        onlyMainContent: !options.fullPage,
        blockAds: true,
        maxAge: options.maxAgeMs ?? LISTING_CACHE_HOURS * 3600 * 1000,
        timeout: SCRAPE_TIMEOUT_MS,
        ...(options.localised && { location: { country: scrapeCountry() } }),
      }),
      // Firecrawl's own timeout, plus time for the response to arrive.
      signal: AbortSignal.timeout(SCRAPE_TIMEOUT_MS + 10_000),
      cache: "no-store",
    });
  } catch (error) {
    const timedOut = error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError");
    if (!timedOut) console.error("Firecrawl request failed", error instanceof Error ? error.message : error);
    // A timed-out call may still have been charged; count it, to stay under budget.
    return { ok: false, error: timedOut ? "timeout" : "failed", credits: timedOut ? 1 : 0 };
  }

  if (!response.ok) {
    // 401 and 402 (bad key, out of credits) need someone to act, so they're logged.
    if (response.status === 401 || response.status === 402) console.error("Firecrawl refused the request", response.status);
    return { ok: false, error: apiStatusError(response.status), credits: 0 };
  }

  const body = (await response.json().catch(() => null)) as { success?: boolean; data?: Record<string, unknown> } | null;
  const data = body?.success ? body.data : undefined;
  const metadata = (data?.metadata && typeof data.metadata === "object" ? data.metadata : {}) as Record<string, unknown>;
  const credits = creditsOf(metadata);
  const siteError = siteStatusError(metadata.statusCode);
  if (siteError) return { ok: false, error: siteError, credits };
  if (!data || typeof data.markdown !== "string") return { ok: false, error: "failed", credits };

  return {
    ok: true,
    markdown: data.markdown.slice(0, MAX_PAGE_CHARS),
    images: data.images,
    metadata,
    rawHtml: typeof data.rawHtml === "string" ? data.rawHtml.slice(0, MAX_RAW_HTML_CHARS) : null,
    credits,
  };
}
