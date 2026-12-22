import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { alertState } from "./prices";

/**
 * Records a price just read off a listing's page, whoever read it (an import, a price
 * check or a restock check), and tells the users whose price alert it meets. Each drop is
 * announced once: `price_alerts.notified_at` is set with the notification and cleared
 * when the price goes back up or the alert is started again.
 *
 * A failure here is logged and never fails the read that found the price.
 */
export async function recordPrice(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  listingId: string,
  { price, currency }: { price: number | null; currency: string | null },
): Promise<void> {
  if (price === null || currency === null) return;
  const failed = (what: string, error: { message: string }) => console.error(`Prices: couldn't ${what}`, listingId, error.message);

  const observed = await admin.from("price_observations").insert({ listing_id: listingId, price, currency });
  if (observed.error) failed("record the price", observed.error);

  const alerts = await admin.from("price_alerts").select("*").eq("listing_id", listingId);
  if (alerts.error) return failed("read the price alerts", alerts.error);
  for (const a of alerts.data) {
    const alert = { startPrice: a.start_price, currency: a.currency, targetPrice: a.target_price, startedAt: a.started_at };
    const hit = alertState(alert, { price, currency, gone: false }) === "hit";
    if (hit === (a.notified_at !== null)) continue;

    const mine = () => admin.from("price_alerts").update({ notified_at: hit ? new Date().toISOString() : null }, { count: "exact" }).eq("user_id", a.user_id).eq("listing_id", listingId);
    if (!hit) {
      const cleared = await mine();
      if (cleared.error) failed("reset a price alert", cleared.error);
      continue;
    }
    // Marked first, and only if still unmarked, so two reads at once send one notification.
    const marked = await mine().is("notified_at", null);
    if (marked.error) failed("mark a price alert", marked.error);
    if (!marked.count) continue;
    const noted = await admin.from("notifications").insert({ user_id: a.user_id, kind: "price_drop", listing_id: listingId });
    if (noted.error) failed("record a price drop", noted.error);
  }
}
