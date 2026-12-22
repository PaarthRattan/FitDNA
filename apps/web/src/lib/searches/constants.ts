/**
 * Tunable limits for saved searches and the scheduler. Change them here, never inline.
 * Each scrape costs about one Firecrawl credit; the defaults keep a few searches and
 * watched items well inside the monthly budget.
 */

/** Saved searches per user. The database enforces the same number (limit_saved_searches). */
export const SAVED_SEARCHES_MAX = 10;

/** How often a search may run. */
export const SEARCH_INTERVALS = [12, 24, 48] as const;
export type SearchInterval = (typeof SEARCH_INTERVALS)[number];
export const SEARCH_DEFAULT_INTERVAL: SearchInterval = 24;

/** New hits per run that are read in full (one credit each, unless the listing was read in the last 48 hours). */
export const SEARCH_FULL_READS_PER_RUN = 2;

/** Results kept from one search page. */
export const SEARCH_MAX_RESULTS = 60;

/** New-hit notifications per run, so a busy search can't flood the user. */
export const SEARCH_NOTIFY_MAX = 5;

/** A search page this fresh in Firecrawl's cache is good enough. */
export const SEARCH_CACHE_MS = 3600 * 1000;

/** A search the site blocked rests this long before it's tried again. */
export const SEARCH_BLOCKED_HOURS = 24;

/** Failures in a row before a search is turned off (the user can turn it back on). */
export const SEARCH_MAX_FAILURES = 3;

/** How often a watched retail item's stock is read again. */
export const RESTOCK_EVERY_HOURS = 48;

/** How often the price of a listing with a price alert is read again. */
export const PRICE_CHECK_EVERY_HOURS = 24;

/** One scheduler run stops starting new jobs after this, inside the route's 300 s limit. */
export const SCHEDULER_DEADLINE_MS = 240_000;

/** Jobs run at once. */
export const SCHEDULER_CONCURRENCY = 2;

/** How long a claimed job is held: longer than any run, so a crashed run frees it again. */
export const SCHEDULER_LEASE_SECONDS = 600;

/** Jobs of each kind claimed per run. */
export const SCHEDULER_CLAIM_LIMIT = 20;

/** Firecrawl credits the scheduler may spend per calendar month (UTC), counting pasted links too. SCRAPE_MONTHLY_CREDITS overrides. */
export const DEFAULT_MONTHLY_CREDITS = 600;
