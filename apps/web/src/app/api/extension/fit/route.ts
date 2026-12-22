import { getUser } from "@/lib/db/auth";
import { loadPageFit } from "@/lib/db/listings";
import { listingFromPage, parsePageReading } from "@/lib/extension/page";
import { toExtensionFit } from "@/lib/extension/respond";
import type { ExtensionError, ExtensionFit } from "@/lib/extension/types";
import { readCapped } from "@/lib/scan/body";

/**
 * The browser extension's one endpoint: what the extension read off a listing page in,
 * the signed-in user's fit out. Nothing is stored and nothing is fetched, so the page
 * text is used once and a user can't change a listing anyone else sees.
 *
 * Signed in by the site's own cookies, which Chrome sends because the extension has
 * permission for this site. Only extension pages may call it: a website's own origin is
 * refused, and there are no CORS headers for one to read the answer with.
 */

/** Text, meta tags, product data and JSON escapes, in up to 4-byte characters. */
const MAX_BODY_BYTES = 800_000;
const EXTENSION_ORIGIN = /^(?:chrome|moz)-extension:\/\/[a-z0-9-]+$/i;

const reply = (status: number, body: ExtensionFit | { error: ExtensionError }) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request): Promise<Response> {
  if (!EXTENSION_ORIGIN.test(request.headers.get("origin") ?? "")) return reply(403, { error: "forbidden" });
  const user = await getUser();
  if (!user) return reply(401, { error: "signed_out" });

  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return reply(400, { error: "bad_request" });
  }
  const bytes = await readCapped(request.body, MAX_BODY_BYTES);
  if (!bytes) return reply(413, { error: "too_large" });
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return reply(400, { error: "bad_request" });
  }
  const page = parsePageReading(body);
  if (!page) return reply(400, { error: "bad_request" });
  const listing = listingFromPage(page);
  if (!listing) return reply(422, { error: "not_a_listing" });

  try {
    return reply(200, toExtensionFit(await loadPageFit(user.id, listing)));
  } catch (error) {
    console.error("Extension: couldn't work out the fit", error instanceof Error ? error.message : error);
    return reply(500, { error: "failed" });
  }
}
