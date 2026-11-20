import "server-only";
import { timingSafeEqual } from "node:crypto";
import { firecrawlEnabled } from "@/lib/listings/firecrawl";
import { DEFAULT_MONTHLY_CREDITS } from "@/lib/searches/constants";

/**
 * Switches for the scheduler. Scheduled scraping fetches marketplace search pages
 * automatically, which these sites' terms may not allow, so it's off unless
 * SCHEDULED_SCRAPING_ENABLED=true, and that stays off for real users until the
 * terms-of-service review (design/ROADMAP.md). It also needs Firecrawl to be on.
 */

export function scheduledScrapingEnabled(): boolean {
  return process.env.SCHEDULED_SCRAPING_ENABLED === "true" && firecrawlEnabled();
}

/** Credits the scheduler may spend this month: SCRAPE_MONTHLY_CREDITS, else the default. */
export function monthlyCredits(): number {
  const n = Number(process.env.SCRAPE_MONTHLY_CREDITS);
  return process.env.SCRAPE_MONTHLY_CREDITS?.trim() && Number.isInteger(n) && n >= 0 ? n : DEFAULT_MONTHLY_CREDITS;
}

/** Scrapes the scheduler starts per minute: SCRAPE_PER_MINUTE, else 8 (Firecrawl's lower plans allow about 10). */
export function scrapesPerMinute(): number {
  const n = Number(process.env.SCRAPE_PER_MINUTE);
  return process.env.SCRAPE_PER_MINUTE?.trim() && Number.isInteger(n) && n > 0 ? n : 8;
}

/** At least this long, so the secret can't be guessed. Vercel sends it as `Authorization: Bearer <CRON_SECRET>`. */
const CRON_SECRET_MIN_LENGTH = 16;

export function cronAuthorized(authorization: string | null): boolean {
  const secret = process.env.CRON_SECRET ?? "";
  if (secret.length < CRON_SECRET_MIN_LENGTH || !authorization) return false;
  const given = Buffer.from(authorization);
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
