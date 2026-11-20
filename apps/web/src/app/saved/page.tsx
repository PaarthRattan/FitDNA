import type { Metadata } from "next";
import { FooterNav, TopBanner } from "@/components/chrome";
import { ListingCard } from "@/components/listing-card";
import { Button, Eyebrow, INPUT, LABEL } from "@/components/ui";
import { loadSavedListings, type ListingSummary } from "@/lib/db/listings";
import { watchSize } from "../listings/actions";

export const metadata: Metadata = { title: "Saved" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function watchStatus(watch: NonNullable<ListingSummary["watch"]>): string {
  if (watch.inStock === null) return `Watching size ${watch.size}. Stock is checked every two days.`;
  return watch.inStock ? `Watching size ${watch.size}: in stock at the last check.` : `Watching size ${watch.size}: sold out. You'll see it on Recommended when it's back.`;
}

/** A shop's product: which size to watch for a restock. */
function WatchForm({ listing: l }: { listing: ListingSummary }) {
  const sizes = l.retail?.sizes ?? [];
  if (sizes.length === 0) return null;
  return (
    <form action={watchSize} className="border border-ink border-t-0 bg-canvas px-4 py-3 flex flex-wrap items-end gap-3 font-body text-sm -mt-[22px]">
      <input type="hidden" name="id" value={l.id} />
      <div className="flex flex-col gap-1">
        <label htmlFor={`watch-${l.id}`} className={LABEL}>
          Restock alert
        </label>
        <select id={`watch-${l.id}`} name="size" defaultValue={l.watch?.size ?? ""} className={INPUT}>
          <option value="">Don&apos;t watch</option>
          {sizes.map((s) => (
            <option key={s.label} value={s.label}>
              Size {s.label}
              {s.inStock ? "" : " (sold out)"}
            </option>
          ))}
        </select>
      </div>
      <Button size="sm" type="submit" variant="secondary">
        Save
      </Button>
      <p className="text-xs text-[#333] basis-full">{l.watch ? watchStatus(l.watch) : "Not watching a size."}</p>
    </form>
  );
}

export default async function SavedPage({ searchParams }: { searchParams: SearchParams }) {
  const listings = await loadSavedListings();
  const updated = (await searchParams).watch === "updated";
  return (
    <>
      <TopBanner title="Saved" callout={`${listings.length} saved`} />
      <Eyebrow tint="sage">Saved</Eyebrow>
      <main className="p-5 flex-1 flex flex-col gap-[22px]">
        {updated && (
          <p role="status" className="border border-ink bg-tint-lime px-3 py-2 font-ui font-bold text-xs">
            Restock alert saved.
          </p>
        )}
        {listings.length === 0 ? (
          <div className="border border-ink p-5 font-body text-sm max-w-xl flex flex-col gap-3">
            <p>Listings you save collect here, with their prediction worked out again from your current Fit Passport.</p>
            <div className="flex gap-2 flex-wrap">
              <Button href="/listings/new">Paste a link</Button>
              <Button href="/search" variant="secondary">
                Your listings
              </Button>
            </div>
          </div>
        ) : (
          listings.map((l) => (
            <div key={l.id} className="flex flex-col gap-[22px]">
              <ListingCard listing={l} />
              {l.retail && <WatchForm listing={l} />}
            </div>
          ))
        )}
      </main>
      <FooterNav />
    </>
  );
}
