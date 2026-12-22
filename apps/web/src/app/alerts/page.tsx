import type { Metadata } from "next";
import Link from "next/link";
import { FooterNav, TopBanner } from "@/components/chrome";
import { Button, Card, CardSub, CardTitle, CardTitleBar, Eyebrow } from "@/components/ui";
import { loadAlertListings } from "@/lib/db/listings";
import { PRICE_ALERT_CAP, PRICE_HISTORY_DAYS } from "@/lib/listings/constants";
import { formatPrice } from "@/lib/listings/labels";
import { priceCheckEnabled } from "@/lib/listings/price-check";
import { alertState, type AlertState } from "@/lib/listings/prices";
import { marketplaceLabel } from "@/lib/listings/url";
import { restartAlert, stopAlert } from "./actions";
import { formatDay } from "./labels";

export const metadata: Metadata = { title: "Price alerts" };

const TINT: Record<AlertState, string> = {
  hit: "bg-tint-lime",
  watching: "bg-canvas",
  ended: "bg-tint-steel",
  gone: "bg-tint-salmon",
};
const ORDER: AlertState[] = ["hit", "watching", "ended", "gone"];

type Watched = Awaited<ReturnType<typeof loadAlertListings>>[number];

function message(l: Watched, state: AlertState): string {
  const { alert } = l;
  const start = formatPrice(alert.startPrice, alert.currency);
  if (state === "gone") return "The marketplace says this listing no longer exists. It may have sold.";
  if (state === "hit") return `Now ${formatPrice(l.price, l.currency)}. It was ${start} when you started watching.`;
  if (state === "ended") return `${PRICE_HISTORY_DAYS} days are up, so we've stopped checking it. Restart to keep watching.`;
  return alert.targetPrice !== null
    ? `Waiting for ${formatPrice(alert.targetPrice, alert.currency)} or less. It was ${start} when you started watching.`
    : `Waiting for any drop below ${start}.`;
}

export default async function AlertsPage() {
  const now = new Date();
  const watched = (await loadAlertListings())
    .map((l) => ({ ...l, state: alertState(l.alert, l, now.getTime()) }))
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
  const hits = watched.filter((l) => l.state === "hit").length;

  return (
    <>
      <TopBanner title="Price alerts" callout={hits > 0 ? `${hits} price drop${hits === 1 ? "" : "s"}` : undefined} />
      <Eyebrow tint="peach">Price alerts</Eyebrow>
      <main className="p-5 flex-1 flex flex-col gap-4">
        {!priceCheckEnabled() && (
          <p className="border border-ink bg-tint-sky px-3 py-2 font-body text-sm max-w-2xl">
            Daily price checks are switched off on this server, so a price only updates when you import the listing again.
          </p>
        )}
        {watched.length === 0 ? (
          <div className="border border-ink p-5 font-body text-sm max-w-xl flex flex-col gap-3">
            <p>
              Nothing watched yet. Open one of your listings and set a price alert; when it gets cheaper, it shows here and on
              your wardrobe.
            </p>
            <div className="flex gap-2 flex-wrap">
              <Button href="/search">Your listings</Button>
              <Button href="/listings/new" variant="secondary">
                Paste a link
              </Button>
            </div>
          </div>
        ) : (
          watched.map((l) => (
            <Card key={l.id} className="max-w-2xl">
              <CardTitleBar>
                <CardTitle>{marketplaceLabel(l.marketplace).toUpperCase()}</CardTitle>
                <CardSub>
                  <Link href={`/search/${l.id}`}>{l.effective.title ?? "Untitled listing"}</Link>
                </CardSub>
                <span className="flex-1" />
                <span className="font-ui font-bold text-sm">{formatPrice(l.price, l.currency)}</span>
              </CardTitleBar>
              <div className={`${TINT[l.state]} px-4 py-3 font-body text-sm leading-[1.45] flex flex-col gap-2.5`}>
                <p>
                  {l.state === "hit" && <b>Price drop! </b>}
                  {message(l, l.state)}
                  {l.prices.length > 0 && l.state !== "gone" && (
                    <span className="text-xs text-[#333]"> Price last seen {formatDay(l.prices[l.prices.length - 1].day)}.</span>
                  )}
                </p>
                <div className="flex gap-2 flex-wrap">
                  {l.url && l.state !== "gone" && (
                    <a
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center border border-ink bg-ink text-canvas font-ui font-bold uppercase text-[11px] leading-none px-2.5 py-1.5 no-underline hover:bg-primary hover:text-canvas"
                    >
                      Open on {marketplaceLabel(l.marketplace)} ↗
                    </a>
                  )}
                  {(l.state === "hit" || l.state === "ended") && l.price !== null && (
                    <form action={restartAlert}>
                      <input type="hidden" name="id" value={l.id} />
                      <Button type="submit" size="sm" variant="secondary">
                        Keep watching from {formatPrice(l.price, l.currency)}
                      </Button>
                    </form>
                  )}
                  <form action={stopAlert}>
                    <input type="hidden" name="id" value={l.id} />
                    <Button type="submit" size="sm" variant="secondary">
                      Stop watching
                    </Button>
                  </form>
                </div>
              </div>
            </Card>
          ))
        )}
        <p className="font-body text-xs text-[#333] max-w-2xl">
          Up to {PRICE_ALERT_CAP} listings at once, checked about once a day for {PRICE_HISTORY_DAYS} days. Alerts show here and on
          your wardrobe; we don&apos;t send emails yet.
        </p>
      </main>
      <FooterNav />
    </>
  );
}
