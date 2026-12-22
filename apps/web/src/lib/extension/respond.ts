import { FIT_ZONES } from "@/lib/fit-zones";
import { FIT_PARTS } from "@/lib/fit/constants";
import type { EffectiveListing, ListingFit } from "@/lib/listings/fit";
import { GAP_ACTIONS, GAP_MESSAGES, PART_LABELS, basisNote, gapHref, listingChips, partNote } from "@/lib/listings/labels";
import type { RetailRecommendation } from "@/lib/listings/retail";
import type { ExtensionFit } from "./types";

/** The panel's contents, in the same words as the fit map page. */
export function toExtensionFit(input: {
  site: string;
  canonicalUrl: string;
  effective: EffectiveListing;
  fit: ListingFit;
  sellerRating: number | null;
  /** From the listing's own size chart. */
  chartSize: string | null;
  /** Shops that sell it in several sizes. */
  retail: { recommendation: RetailRecommendation | null } | null;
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
    site: input.site,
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
    bestSize: input.retail?.recommendation?.label ?? input.chartSize,
    chips: listingChips(effective, { sellerRating: input.sellerRating, isDemo: false, retail: input.retail }),
    imported: importedId !== null,
    action,
  };
}
