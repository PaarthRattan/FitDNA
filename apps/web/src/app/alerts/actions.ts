"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/db/auth";
import { loadListing } from "@/lib/db/listings";
import { PRICE_ALERT_CAP } from "@/lib/listings/constants";
import { parseTarget } from "@/lib/listings/prices";
import { echo, isUuid, type FieldErrors } from "@/lib/passport/parse";
import { createClient } from "@/lib/supabase/server";

/**
 * Price alert mutations. Server Actions are public endpoints: the user comes only from
 * the session, the listing is re-checked against what they may see, and the starting
 * price is read from the listing, never from the form.
 */

export type AlertFormState = { errors: FieldErrors; values: Record<string, string> } | null;

async function visibleListing(id: unknown, returnTo: string) {
  const user = await getUser();
  const supabase = await createClient();
  if (!user || !supabase) redirect(`/login?next=${encodeURIComponent(returnTo)}`);
  const listing = isUuid(id) ? await loadListing(id) : null;
  return { user, supabase, listing: listing?.signedIn && !listing.summary.isDemo ? listing.summary : null };
}

export async function watchPrice(_prev: AlertFormState, formData: FormData): Promise<AlertFormState> {
  const values = echo(formData, ["id", "target"]);
  const { id } = values;
  const { user, supabase, listing } = await visibleListing(id, isUuid(id) ? `/search/${id}` : "/alerts");
  if (!listing || listing.price === null || listing.currency === null) {
    return { errors: { form: "This listing has no price to watch." }, values };
  }
  const parsed = parseTarget(values.target, listing.price);
  if (!parsed.ok) return { errors: { target: parsed.message }, values };

  const { error } = await supabase.from("price_alerts").upsert(
    {
      user_id: user.id,
      listing_id: listing.id,
      start_price: listing.price,
      currency: listing.currency,
      target_price: parsed.target,
      started_at: new Date().toISOString(),
    },
    { onConflict: "user_id,listing_id" },
  );
  if (error?.message.includes("price_alert_cap")) {
    return { errors: { form: `You're watching ${PRICE_ALERT_CAP} listings, the most at once. Stop watching one first.` }, values };
  }
  if (error) {
    console.error("Price alerts: couldn't save", error.message);
    return { errors: { form: "Couldn't set the alert. Please try again." }, values };
  }
  redirect(`/search/${listing.id}?saved=alert`);
}

/** Starts the alert again from today's price. A target already reached is dropped, so the next drop counts. */
export async function restartAlert(formData: FormData) {
  const { user, supabase, listing } = await visibleListing(formData.get("id"), "/alerts");
  const price = listing?.price ?? null;
  if (listing?.alert && price !== null && listing.currency !== null) {
    const target = listing.alert.targetPrice;
    const { error } = await supabase
      .from("price_alerts")
      .update({
        start_price: price,
        currency: listing.currency,
        target_price: target !== null && target < price && listing.currency === listing.alert.currency ? target : null,
        started_at: new Date().toISOString(),
      })
      .eq("user_id", user.id)
      .eq("listing_id", listing.id);
    if (error) fail("restart the alert", error);
  }
  revalidatePath("/alerts");
  redirect("/alerts");
}

export async function stopAlert(formData: FormData) {
  const id = formData.get("id");
  const { user, supabase } = await visibleListing(id, "/alerts");
  if (isUuid(id)) {
    const { error } = await supabase.from("price_alerts").delete().eq("user_id", user.id).eq("listing_id", id);
    if (error) fail("remove the alert", error);
  }
  revalidatePath("/alerts");
  redirect("/alerts");
}

function fail(what: string, error: { message: string }): never {
  console.error(`Price alerts: couldn't ${what}`, error.message);
  throw new Error(`Couldn't ${what}. Please try again.`);
}
