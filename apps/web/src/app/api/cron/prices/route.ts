import { createHash, timingSafeEqual } from "node:crypto";
import { checkPrices, priceCheckEnabled } from "@/lib/listings/price-check";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The daily price check for watched listings, called by the schedule in vercel.json,
 * which sends CRON_SECRET as a bearer token. Refuses everyone when no secret is set.
 * Safe to run twice: a listing is read at most once a day.
 *
 * Seconds; a literal, for Next. See PRICE_CHECK_START_BY_MS.
 */
export const maxDuration = 300;

const digest = (value: string) => createHash("sha256").update(value).digest();

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`));
}

const reply = (status: number, body: object) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request): Promise<Response> {
  if (!authorised(request)) return reply(401, { error: "unauthorized" });
  if (!priceCheckEnabled()) return reply(200, { skipped: "disabled" });
  const admin = createAdminClient();
  if (!admin) return reply(503, { error: "not_configured" });
  try {
    const result = await checkPrices(admin);
    console.info("Price check", JSON.stringify(result));
    return reply(200, result);
  } catch (error) {
    console.error("Price check failed", error instanceof Error ? error.message : error);
    return reply(500, { error: "failed" });
  }
}
