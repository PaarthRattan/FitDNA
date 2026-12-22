import { FIT_ZONES } from "@/lib/fit-zones";
import { FIT_PARTS } from "@/lib/fit/constants";
import type { SizeRecommendation } from "@/lib/fit/types";
import type { EffectiveListing, ListingFit } from "@/lib/listings/fit";
import { GAP_ACTIONS, GAP_MESSAGES, PART_LABELS, basisNote, gapHref, listingChips, partNote } from "@/lib/listings/labels";
import { marketplaceLabel } from "@/lib/listings/url";
import type { ExtensionFit } from "./types";

/** The panel's contents, in the same words as the fit map page. */
export function toExtensionFit(input: {
  marketplace: string;
  canonicalUrl: string;
  effective: EffectiveListing;
  fit: ListingFit;
  sellerRating: number | null;
  recommendation: SizeRecommendation | null;
  /** The listing's id, when the user has imported it. */
  importedId: string | null;
}): ExtensionFit {
  const { effective, fit, importedId } = input;
  const prediction = fit.prediction;
  const importPath = `/listings/new?url=${encodeURIComponent(input.canonicalUrl)}`;

  let action = importedId ? { label: "Open the fit map", path: `/search/${importedId}` } : { label: "Save to FitDNA", path: importPath };
  if (fit.gap === "passport") action = { label: GAP_ACTIONS.passport, path: gapHref("passport", "") };
  else if (fit.gap) action = { label: GAP_ACTIONS[fit.gap], path: importedId ? gapHref(fit.gap, importedId) : importPath };

  return {
    site: marketplaceLabel(input.marketplace),
    title: effective.title,
    prediction: prediction?.overall
      ? {
          zone: prediction.overall,
          zoneLabel: FIT_ZONES[prediction.overall].label,
          verdict: prediction.verdict,
          basis: basisNote(effective),
          confidence: prediction.confidence,
          score: fit.score?.score ?? null,
          parts: FIT_PARTS.map((part) => {
            const result = prediction.parts[part];
            return {
              label: PART_LABELS[part],
              zoneLabel: result.zone ? FIT_ZONES[result.zone].label : null,
              note: partNote(result, effective.category),
            };
          }),
        }
      : null,
    gap: fit.gap ? GAP_MESSAGES[fit.gap] : null,
    bestSize: input.recommendation?.label ?? null,
    chips: listingChips(effective, { sellerRating: input.sellerRating, isDemo: false }),
    imported: importedId !== null,
    action,
  };
}
