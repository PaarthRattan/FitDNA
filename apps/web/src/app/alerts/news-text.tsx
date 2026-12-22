import type { ListingNews } from "@/lib/db/listings";
import { formatPrice } from "@/lib/listings/labels";

/** What happened, to follow the listing's title: "is back in size M." or "is now $140, was $185." */
export function NewsText({ news: { kind, listing, size } }: { news: ListingNews }) {
  if (kind === "restock") return <>is back in size {size}.</>;
  if (!listing?.alert) return null;
  return (
    <>
      is now <b>{formatPrice(listing.price, listing.currency)}</b>, was {formatPrice(listing.alert.startPrice, listing.alert.currency)}.
    </>
  );
}
