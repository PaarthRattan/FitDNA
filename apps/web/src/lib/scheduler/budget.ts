import "server-only";
import type { Admin } from "@/lib/listings/import";

/**
 * The monthly Firecrawl credit budget, read from the ledger (`scrape_runs`, which
 * records every scrape, pasted links included). Jobs reserve a credit before each
 * scrape and settle it with what Firecrawl reported, so two jobs running at once can't
 * both spend the last credit.
 *
 * Reserving also paces the run: scrapes start at least `gapMs` apart, across all jobs,
 * because Firecrawl answers 429 (busy) past its per-minute rate limit (seen 2026-11-19
 * after about ten scrapes in 30 seconds).
 */
export class CreditBudget {
  private reserved = 0;
  private nextStart = 0;
  private gapMs = 0;

  private constructor(
    private readonly limit: number,
    private used: number,
  ) {}

  /** At most `perMinute` scrape starts a minute from here on. */
  pace(perMinute: number): this {
    this.gapMs = perMinute > 0 ? Math.ceil(60_000 / perMinute) : 0;
    return this;
  }

  /** Reserves a credit, then waits for this scrape's turn. False when the credits aren't there. */
  async take(n = 1): Promise<boolean> {
    if (!this.reserve(n)) return false;
    const now = Date.now();
    const start = Math.max(now, this.nextStart);
    this.nextStart = start + this.gapMs;
    if (start > now) await new Promise((resolve) => setTimeout(resolve, start - now));
    return true;
  }

  /** The first moment of this calendar month, UTC. */
  static monthStart(now = new Date()): string {
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  }

  static async load(admin: Admin, limit: number): Promise<CreditBudget> {
    const { data, error } = await admin.rpc("scrape_credits_since", { p_since: CreditBudget.monthStart() });
    // If the ledger can't be read, spend nothing rather than risk overspending.
    return new CreditBudget(limit, error || typeof data !== "number" ? limit : data);
  }

  get spent(): number {
    return this.used;
  }

  get exhausted(): boolean {
    return this.used + this.reserved >= this.limit;
  }

  /** Holds `n` credits for a scrape about to start; false when they aren't there. */
  reserve(n = 1): boolean {
    if (this.used + this.reserved + n > this.limit) return false;
    this.reserved += n;
    return true;
  }

  /** Releases a reservation and records what the scrape actually cost. */
  settle(reserved: number, actual: number): void {
    this.reserved = Math.max(0, this.reserved - reserved);
    this.used += actual;
  }
}
