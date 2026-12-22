"use server";

import { redirect } from "next/navigation";
import { getUser } from "@/lib/db/auth";
import { echo, isUuid, type FieldErrors } from "@/lib/passport/parse";
import { SAVED_SEARCHES_MAX } from "@/lib/searches/constants";
import { SAVED_SEARCH_FIELDS, parseSavedSearchForm } from "@/lib/searches/parse";
import { createClient } from "@/lib/supabase/server";

/**
 * Saved searches and their results. Every action checks the user itself (Server
 * Actions are public endpoints) and filters writes by their id on top of row-level
 * security. Column grants limit what users can change: the search itself, a result's
 * "hidden", never the scheduler's run state.
 */

export type FormState = { errors: FieldErrors; values: Record<string, string> } | null;

async function session(returnTo: string) {
  const user = await getUser();
  const supabase = await createClient();
  if (!user || !supabase) redirect(`/login?next=${encodeURIComponent(returnTo)}`);
  return { user, supabase };
}

function fail(what: string, error: { message: string }): never {
  console.error(`Saved searches: couldn't ${what}`, error.message);
  throw new Error(`Couldn't ${what}. Please try again.`);
}

export async function saveSearch(_prev: FormState, formData: FormData): Promise<FormState> {
  const values: Record<string, string> = { ...echo(formData, SAVED_SEARCH_FIELDS), sizes: formData.getAll("sizes").join(",") };
  const { user, supabase } = await session("/searches");
  const parsed = parseSavedSearchForm(formData);
  if (!parsed.ok) return { errors: parsed.errors, values };

  const v = parsed.value;
  const row = {
    marketplace: v.marketplace,
    domain: v.domain,
    department: v.department,
    query: v.query,
    category: v.category,
    size_labels: v.sizeLabels,
    max_price: v.maxPrice,
    interval_hours: v.intervalHours,
  };
  const id = values.id;
  if (id) {
    if (!isUuid(id)) return { errors: { form: "That saved search couldn't be found." }, values };
    const { error, count } = await supabase
      .from("saved_searches")
      .update({ ...row, enabled: true }, { count: "exact" })
      .eq("id", id)
      .eq("user_id", user.id);
    if (error) fail("change the search", error);
    if (!count) return { errors: { form: "That saved search couldn't be found." }, values };
  } else {
    const { error } = await supabase.from("saved_searches").insert({ ...row, user_id: user.id });
    if (error?.message.includes("limit reached")) {
      return { errors: { form: `You have ${SAVED_SEARCHES_MAX} saved searches, the most there can be. Delete one first.` }, values };
    }
    if (error) fail("save the search", error);
  }
  redirect(`/searches?saved=${id ? "changed" : "added"}`);
}

async function searchId(formData: FormData, returnTo: string) {
  const id = formData.get("id");
  if (!isUuid(id)) redirect(returnTo);
  return { id, ...(await session(returnTo)) };
}

export async function toggleSearch(formData: FormData) {
  const { id, user, supabase } = await searchId(formData, "/searches");
  const enabled = formData.get("enabled") === "true";
  const { error } = await supabase.from("saved_searches").update({ enabled }).eq("id", id).eq("user_id", user.id);
  if (error) fail(enabled ? "turn the search back on" : "pause the search", error);
  redirect("/searches");
}

/** Deletes the search; its results and their notifications go with it. */
export async function deleteSearch(formData: FormData) {
  const { id, user, supabase } = await searchId(formData, "/searches");
  const { error } = await supabase.from("saved_searches").delete().eq("id", id).eq("user_id", user.id);
  if (error) fail("delete the search", error);
  redirect("/searches?saved=deleted");
}

export async function hideResult(formData: FormData) {
  const { id, user, supabase } = await searchId(formData, "/recommended");
  const { error } = await supabase.from("search_results").update({ hidden: true }).eq("id", id).eq("user_id", user.id);
  if (error) fail("hide the result", error);
  redirect("/recommended");
}
