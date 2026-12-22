import Link from "next/link";
import type { ReactNode } from "react";
import { Card, CardSub, CardTitle, CardTitleBar, TD, TD_BOLD } from "@/components/ui";
import type { ListingSummary } from "@/lib/db/listings";
import { PRICE_HISTORY_DAYS } from "@/lib/listings/constants";
import { formatPrice } from "@/lib/listings/labels";
import { summarisePrices } from "@/lib/listings/prices";
import { formatDay } from "./labels";

/** Price changes shown; the newest ones, when there are more. */
const MAX_CHANGES = 6;

/** A listing's own price history, with room for the alert form. */
export function PriceCard({ listing: l, children }: { listing: ListingSummary; children?: ReactNode }) {
  const summary = summarisePrices(l.prices);
  const price = (n: number) => formatPrice(n, l.currency);
  return (
    <Card>
      <CardTitleBar>
        <CardTitle>PRICE</CardTitle>
        <CardSub>{`This listing's own prices, last ${PRICE_HISTORY_DAYS} days`}</CardSub>
      </CardTitleBar>
      {l.gone && (
        <p className="bg-tint-salmon border-b border-ink px-4 py-2.5 font-body text-sm">
          The marketplace says this listing no longer exists. It may have sold.
        </p>
      )}
      {summary && (
        <div className="overflow-x-auto">
          <table className="border-collapse w-full">
            <tbody>
              {summary.changes.slice(-MAX_CHANGES).map((c, i, shown) => (
                <tr key={c.day}>
                  <td className={TD}>{i === 0 && shown.length === summary.changes.length ? `First seen ${formatDay(c.day)}` : formatDay(c.day)}</td>
                  <td className={TD_BOLD}>{price(c.price)}</td>
                </tr>
              ))}
              {summary.changes.length > 1 && (
                <tr className="bg-tint-steel">
                  <td className={TD}>Lowest / highest</td>
                  <td className={TD_BOLD}>
                    {price(summary.low.price)} / {price(summary.high.price)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {l.alert && (
        <p className="px-4 py-3 font-body text-sm">
          You&apos;re watching this for{" "}
          {l.alert.targetPrice !== null
            ? `a price of ${formatPrice(l.alert.targetPrice, l.alert.currency)} or less`
            : `any drop below ${formatPrice(l.alert.startPrice, l.alert.currency)}`}
          . <Link href="/alerts">Price alerts</Link>
        </p>
      )}
      {children && <div className="px-4 py-3">{children}</div>}
    </Card>
  );
}
