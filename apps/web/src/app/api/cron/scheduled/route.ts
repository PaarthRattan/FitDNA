import { cronAuthorized, scheduledScrapingEnabled } from "@/lib/scheduler/config";
import { runScheduled } from "@/lib/scheduler/run";

/**
 * GET /api/cron/scheduled: one scheduler run (saved searches, restock checks and price
 * alerts). Called hourly by the schedule in vercel.json, which sends `Authorization:
 * Bearer <CRON_SECRET>`; locally, call it with curl and the same header. Off unless
 * SCHEDULED_SCRAPING_ENABLED=true (and Firecrawl is on): see src/lib/scheduler/config.ts.
 */

/** Seconds; needs Vercel Pro (fluid compute). The run itself stops starting jobs at 240 s. Must stay a literal. */
export const maxDuration = 300;

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return reply({ error: "unauthorized" }, 401);
  if (!scheduledScrapingEnabled()) return reply({ error: "disabled" }, 503);
  const summary = await runScheduled();
  if (!summary) return reply({ error: "not_configured" }, 503);
  return reply(summary);
}
