import type { GarmentCategory } from "@/lib/fit/types";
import { guessCategory } from "@/lib/listings/extract-measurements";
import { sameSize } from "@/lib/listings/sizes";
import { SEARCH_FULL_READS_PER_RUN } from "./constants";
import type { SearchCard } from "./results";

/**
 * Which results a saved search keeps, and which new ones are worth reading in full.
 * Decided only from the search's own filters (garment type, sizes, top price), never
 * from the user's body measurements: the scheduler runs without the user, and body data
 * stays behind the user's own session. Pure.
 */

export interface SearchFilters {
  category: GarmentCategory | null;
  sizeLabels: string[];
  maxPrice: number | null;
}

/** A card the search should keep: not out of scope, under the price, and in one of the sizes when it says. */
export function matchesSearch(card: SearchCard, filters: SearchFilters): boolean {
  const guessed = guessCategory(card.title);
  if (guessed === "out_of_scope") return false;
  if (filters.category && guessed && guessed !== filters.category) return false;
  if (filters.maxPrice !== null && card.price !== null && card.price > filters.maxPrice) return false;
  if (filters.sizeLabels.length > 0) {
    const wanted = (label: string) => filters.sizeLabels.some((s) => sameSize(s, label));
    if (card.sizeLabel && !wanted(card.sizeLabel)) return false;
    if (card.sizes.length > 0 && !card.sizes.some(wanted)) return false;
  }
  return true;
}

/** Whether the card confirms one of the wanted sizes, rather than just not ruling them out. */
function confirmsSize(card: SearchCard, filters: SearchFilters): boolean {
  if (filters.sizeLabels.length === 0) return card.sizeLabel !== null || card.sizes.length > 0;
  const labels = card.sizeLabel ? [card.sizeLabel] : card.sizes;
  return labels.some((l) => filters.sizeLabels.some((s) => sameSize(s, l)));
}

/**
 * The new results to read in full this run: those that confirm a wanted size first,
 * then the rest, each group in page order (newest first where the site sorts that way).
 */
export function pickFullReads(newCards: SearchCard[], filters: SearchFilters, max = SEARCH_FULL_READS_PER_RUN): SearchCard[] {
  const confirmed = newCards.filter((c) => confirmsSize(c, filters));
  const rest = newCards.filter((c) => !confirmsSize(c, filters));
  return [...confirmed, ...rest].slice(0, max);
}
