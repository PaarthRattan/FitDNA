import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { FooterNav, TopBanner } from "@/components/chrome";
import { ListingCard } from "@/components/listing-card";
import { Button, Card, CardSub, CardTitle, CardTitleBar, Eyebrow, Sticker } from "@/components/ui";
import type { ListingNews } from "@/lib/db/listings";
import { loadRecommended, notificationsSeenLater, type RecommendedHit } from "@/lib/db/searches";
import { FIT_ZONES } from "@/lib/fit-zones";
import { formatPrice } from "@/lib/listings/labels";
import { NewsText } from "../alerts/news-text";
import { hideResult } from "../searches/actions";

export const metadata: Metadata = { title: "Recommended" };

/** The size a hit is for, in words. */
function sizeText(h: RecommendedHit): string | null {
  if (h.sizeLabel) return `Size ${h.sizeLabel}`;
  if (h.sizes.length) return `Sizes ${h.sizes.join(", ")}`;
  return null;
}

function HitCard({ hit }: { hit: RecommendedHit }) {
  const fit = hit.listing?.fit;
  const zone = fit?.prediction?.overall ?? hit.estimate?.overall ?? null;
  const tint = zone ? FIT_ZONES[zone].bg : "bg-canvas";
  const details = [hit.siteLabel, formatPrice(hit.price, hit.currency), sizeText(hit)].filter(Boolean).join(" · ");
  return (
    <Card>
      <CardTitleBar className="items-center">
        {hit.isNew && (
          <Sticker rotate={-4} className="self-center">
            NEW
          </Sticker>
        )}
        <CardTitle>{hit.title ?? "Untitled result"}</CardTitle>
        <CardSub>{details}</CardSub>
      </CardTitleBar>
      <div className={`${tint} px-4 py-3 font-body text-sm leading-[1.45] flex flex-col gap-2.5 items-start`}>
        {hit.listing && fit?.prediction ? (
          <p>
            <b>{fit.prediction.verdict}</b> Score {fit.score?.score ?? "—"}.
          </p>
        ) : hit.listing ? (
          <p>Read in full. Check its numbers to see how it fits.</p>
        ) : hit.estimate?.overall ? (
          <p>
            <b>Probably {FIT_ZONES[hit.estimate.overall].label.toLowerCase()}</b> in size {hit.estimate.sizeLabel}, from typical
            measurements for that size. Read the listing for a real prediction.
          </p>
        ) : (
          <p>Not read yet: there&apos;s no size to estimate from.</p>
        )}
        <p className="text-xs text-[#333]">From your search “{hit.query}”.</p>
        <div className="flex gap-2 flex-wrap">
          {hit.listing ? (
            <Button size="sm" href={`/search/${hit.listing.id}`}>
              View fit map
            </Button>
          ) : (
            <Button size="sm" href={`/listings/new?url=${encodeURIComponent(hit.url)}`}>
              Read this listing
            </Button>
          )}
          <Button size="sm" variant="secondary" href={hit.url}>
            Open on {hit.siteLabel} ↗
          </Button>
          <form action={hideResult}>
            <input type="hidden" name="id" value={hit.id} />
            <Button size="sm" type="submit" variant="secondary">
              Hide
            </Button>
          </form>
        </div>
      </div>
    </Card>
  );
}

function NewsLine({ news: n }: { news: ListingNews }) {
  return (
    <p className="border border-ink bg-tint-lime px-3 py-2 font-body text-sm flex flex-wrap gap-2 items-center">
      {n.isNew && <Sticker rotate={-4}>NEW</Sticker>}
      <span>
        <b>{n.listing?.effective.title ?? "A saved item"}</b> <NewsText news={n} />
      </span>
      {n.listing && <Link href={`/search/${n.listing.id}`}>View fit map</Link>}
    </p>
  );
}

export default async function RecommendedPage() {
  const { hits, hidden, fitting, news, unseenIds } = await loadRecommended();
  // Shown now, so they're no longer new next time.
  after(await notificationsSeenLater(unseenIds));
  const restocks = news.filter((n) => n.kind === "restock");
  const drops = news.filter((n) => n.kind === "price_drop");
  const empty = hits.length === 0 && fitting.length === 0 && news.length === 0 && hidden === 0;

  return (
    <>
      <TopBanner title="Recommended" callout={`${hits.length + fitting.length} for you`} />
      <Eyebrow tint="lime">Recommended</Eyebrow>
      <main className="p-5 flex-1 flex flex-col gap-[22px]">
        {empty && (
          <div className="border border-ink p-5 font-body text-sm max-w-xl flex flex-col gap-3">
            <p>
              Listings that fit you collect here: from links you paste, and from saved searches that check Grailed, eBay,
              SSENSE and END. for you. So do restocks and price drops you asked about.
            </p>
            <div className="flex gap-2 flex-wrap">
              <Button href="/searches">Set up a saved search</Button>
              <Button href="/listings/new" variant="secondary">
                Paste a link
              </Button>
            </div>
          </div>
        )}

        {drops.length > 0 && (
          <section className="flex flex-col gap-3" aria-labelledby="drops">
            <h2 id="drops" className="font-display font-black text-lg">
              PRICE DROPS
            </h2>
            {drops.map((n) => (
              <NewsLine key={n.id} news={n} />
            ))}
          </section>
        )}

        {restocks.length > 0 && (
          <section className="flex flex-col gap-3" aria-labelledby="restocks">
            <h2 id="restocks" className="font-display font-black text-lg">
              BACK IN STOCK
            </h2>
            {restocks.map((r) => (
              <NewsLine key={r.id} news={r} />
            ))}
          </section>
        )}

        {hits.length > 0 && (
          <section className="flex flex-col gap-3" aria-labelledby="hits">
            <h2 id="hits" className="font-display font-black text-lg">
              FROM YOUR SAVED SEARCHES
            </h2>
            {hits.map((h) => (
              <HitCard key={h.id} hit={h} />
            ))}
          </section>
        )}
        {hidden > 0 && (
          <p className="font-body text-xs text-[#333]">
            {hidden} search result{hidden === 1 ? "" : "s"} {hidden === 1 ? "is" : "are"} predicted tight or oversized on you, so{" "}
            {hidden === 1 ? "it isn't" : "they aren't"} shown.
          </p>
        )}

        {fitting.length > 0 && (
          <section className="flex flex-col gap-[22px]" aria-labelledby="fitting">
            <h2 id="fitting" className="font-display font-black text-lg">
              YOUR LISTINGS THAT FIT
            </h2>
            {fitting.map((l, i) => (
              <ListingCard key={l.id} listing={l} best={i === 0} />
            ))}
          </section>
        )}
      </main>
      <FooterNav />
    </>
  );
}
