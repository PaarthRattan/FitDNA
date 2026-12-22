import type { FitZone } from "@/lib/fit-zones";
import { predictFit } from "@/lib/fit/engine";
import { genericMeasurements } from "@/lib/fit/generic-sizes";
import { fitsMe, purchaseScore } from "@/lib/fit/score";
import type { GarmentCategory } from "@/lib/fit/types";
import { guessCategory } from "@/lib/listings/extract-measurements";
import type { FitContext } from "@/lib/listings/fit";
import { recommendRetailSize } from "@/lib/listings/retail";
import type { SearchCard } from "./results";

/**
 * A rough fit for a search result that hasn't been read in full: typical measurements
 * for the size on the card (resale), or for the size likely to be the user's among
 * those the card lists (retail). Computed on read, with the user's own session, like
 * every other prediction. Always labelled an estimate; reading the listing replaces it.
 */

export interface CardEstimate {
  category: GarmentCategory | null;
  /** The size the estimate is for: the card's own, or the likely one among those on sale. */
  sizeLabel: string | null;
  overall: FitZone | null;
  score: number | null;
  fitsMe: boolean;
}

export function estimateCard(card: SearchCard, searchCategory: GarmentCategory | null, context: FitContext): CardEstimate {
  const guessed = guessCategory(card.title);
  const category = searchCategory ?? (guessed === "out_of_scope" ? null : guessed);
  const none: CardEstimate = { category, sizeLabel: card.sizeLabel, overall: null, score: null, fitsMe: false };
  if (!category) return none;

  let sizeLabel = card.sizeLabel;
  if (!sizeLabel && card.sizes.length > 0) {
    const sizes = card.sizes.map((label) => ({ label, inStock: true }));
    sizeLabel = recommendRetailSize({ category, stretch: "none", sizes, guide: null, context })?.label ?? null;
  }
  const measurements = sizeLabel ? genericMeasurements(category, sizeLabel) : undefined;
  if (!measurements) return { ...none, sizeLabel };

  const prediction = predictFit({ body: context.body, references: context.references, candidate: { category, stretch: "none", measurements } });
  const score = prediction.overall ? purchaseScore({ prediction }).score : null;
  return { category, sizeLabel, overall: prediction.overall, score, fitsMe: fitsMe(prediction.overall, score) };
}
