import type { Metadata } from "next";
import Link from "next/link";
import { FooterNav, TopBanner } from "@/components/chrome";
import { Button, Card, CardSub, CardTitle, CardTitleBar, Eyebrow } from "@/components/ui";
import { loadSavedSearch, loadSavedSearches, type SavedSearchView } from "@/lib/db/searches";
import { GARMENT_CATEGORIES } from "@/lib/passport/fields";
import { SAVED_SEARCHES_MAX } from "@/lib/searches/constants";
import { deleteSearch, toggleSearch } from "./actions";
import { SearchForm } from "./search-form";

export const metadata: Metadata = { title: "Saved searches" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const SAVED: Record<string, string> = {
  added: "Saved. It'll be checked within the hour, then on its schedule.",
  changed: "Changes saved.",
  deleted: "Search deleted, with its results.",
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const EVERY: Record<number, string> = { 12: "every 12 hours", 24: "once a day", 48: "every 2 days" };

function filters(s: SavedSearchView): string {
  const parts = [s.siteLabel === "eBay" ? s.domain : s.siteLabel];
  if (s.department) parts.push(s.department === "men" ? "Men" : "Women");
  parts.push(GARMENT_CATEGORIES.find((c) => c.value === s.category)?.label ?? "Any top or jacket");
  if (s.sizeLabels.length) parts.push(`size ${s.sizeLabels.join(", ")}`);
  if (s.maxPrice !== null) parts.push(`up to ${s.maxPrice}`);
  parts.push(EVERY[s.intervalHours] ?? `every ${s.intervalHours} hours`);
  return parts.join(" · ");
}

/** Where the search stands, in words. */
function status(s: SavedSearchView): string {
  if (!s.enabled) return s.failCount > 0 ? `Turned off after ${s.failCount} failed checks. Turn it back on to try again.` : "Paused.";
  if (s.blockedUntil && new Date(s.blockedUntil) > new Date()) return `The site blocked the last check. Trying again from ${when(s.blockedUntil)} on.`;
  if (!s.lastRunAt) return "Not checked yet.";
  if (s.lastStatus === "empty") return `Checked ${when(s.lastRunAt)}: no results could be read from the page.`;
  if (s.lastStatus === "failed") return `The check on ${when(s.lastRunAt)} failed. It'll try again.`;
  return `Checked ${when(s.lastRunAt)}: ${s.lastResultCount ?? 0} matching result${s.lastResultCount === 1 ? "" : "s"}.`;
}

export default async function SearchesPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const { searches, running } = await loadSavedSearches();
  const editing = first(params.edit) ? await loadSavedSearch(first(params.edit)!) : null;
  const saved = SAVED[first(params.saved) ?? ""];
  const full = searches.length >= SAVED_SEARCHES_MAX && !editing;

  return (
    <>
      <TopBanner title="Saved searches" callout={`${searches.length} of ${SAVED_SEARCHES_MAX}`} />
      <Eyebrow tint="peach">Saved searches</Eyebrow>
      <main className="p-5 flex-1 flex flex-col gap-5 max-w-3xl">
        {saved && (
          <p role="status" className="border border-ink bg-tint-lime px-3 py-2 font-ui font-bold text-xs">
            {saved}
          </p>
        )}
        {!running && (
          <p className="border border-ink bg-tint-steel px-3 py-2 font-body text-sm">
            <b>Development only.</b> Saved searches don&apos;t run on this server yet: checking a site&apos;s search
            results on a schedule waits for a review of each site&apos;s terms. You can still set them up.
          </p>
        )}
        <p className="font-body text-sm leading-[1.45]">
          FitDNA checks each search on Grailed, eBay, SSENSE or END. on its schedule, keeps the results in your sizes
          and price, reads the two most promising new ones in full, and shows what fits on{" "}
          <Link href="/recommended">Recommended</Link>. It never uses your measurements to search: only the filters you set
          here.
        </p>

        {searches.map((s) => (
          <Card key={s.id}>
            <CardTitleBar>
              <CardTitle>{s.query}</CardTitle>
              <CardSub>{filters(s)}</CardSub>
            </CardTitleBar>
            <div className="p-4 flex flex-col gap-3 font-body text-sm">
              <p>
                {status(s)} {s.results > 0 && <span>{s.results} kept{s.unseen > 0 && <b>, {s.unseen} new</b>}.</span>}
              </p>
              <div className="flex gap-2 flex-wrap">
                {s.openUrl && (
                  <Button size="sm" variant="secondary" href={s.openUrl}>
                    Open on {s.siteLabel} ↗
                  </Button>
                )}
                <Button size="sm" variant="secondary" href={`/searches?edit=${s.id}`}>
                  Change
                </Button>
                <form action={toggleSearch}>
                  <input type="hidden" name="id" value={s.id} />
                  <input type="hidden" name="enabled" value={s.enabled ? "false" : "true"} />
                  <Button size="sm" type="submit" variant="secondary">
                    {s.enabled ? "Pause" : "Turn back on"}
                  </Button>
                </form>
                <form action={deleteSearch}>
                  <input type="hidden" name="id" value={s.id} />
                  <Button size="sm" type="submit" variant="secondary">
                    Delete
                  </Button>
                </form>
              </div>
            </div>
          </Card>
        ))}

        <Card>
          <CardTitleBar>
            <CardTitle>{editing ? "CHANGE THIS SEARCH" : "ADD A SEARCH"}</CardTitle>
          </CardTitleBar>
          <div className="p-4">
            {full ? (
              <p className="font-body text-sm">You have {SAVED_SEARCHES_MAX} saved searches, the most there can be. Delete one to add another.</p>
            ) : (
              <SearchForm
                key={editing?.id ?? "new"}
                initial={
                  editing
                    ? {
                        id: editing.id,
                        query: editing.query,
                        marketplace: editing.marketplace,
                        domain: editing.domain,
                        department: editing.department ?? "",
                        category: editing.category ?? "",
                        sizes: editing.sizeLabels.join(","),
                        maxPrice: editing.maxPrice === null ? "" : String(editing.maxPrice),
                        interval: String(editing.intervalHours),
                      }
                    : undefined
                }
              />
            )}
          </div>
        </Card>
      </main>
      <FooterNav />
    </>
  );
}
