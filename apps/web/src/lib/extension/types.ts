/**
 * What the browser extension (apps/extension) and /api/extension/fit say to each other.
 * No imports beyond types: the extension bundles this file.
 */
import type { FitZone } from "@/lib/fit-zones";

/** The page's meta tags the extension reads, and nothing else from <head>. */
export const PAGE_META_KEYS = [
  "og:title",
  "og:url",
  "og:type",
  "og:site_name",
  "og:description",
  "description",
  "product:price:amount",
  "product:price:currency",
  "og:price:amount",
  "og:price:currency",
  "product:condition",
] as const;

/** Page text sent at most. Listing details are near the top. */
export const PAGE_TEXT_MAX = 60_000;
export const PAGE_META_MAX = 5_000;
/** Product data sent at most: every size's stock can take a few tens of kilobytes. */
export const PAGE_DATA_MAX = 150_000;

export interface PageReading {
  /** The address of the page, as the browser has it. */
  url: string;
  /** The document's title. */
  title: string;
  meta: Partial<Record<(typeof PAGE_META_KEYS)[number], string>>;
  text: string;
  /** The page's own product data, as HTML: its JSON-LD product and its size picker. For shops' stock per size. */
  data: string;
}

export interface ExtensionFit {
  site: string;
  title: string | null;
  /** Null when there's no prediction; then `gap` says why. */
  prediction: {
    zone: FitZone;
    zoneLabel: string;
    verdict: string;
    /** Where the numbers came from. */
    basis: string;
    /** 0–100. */
    confidence: number;
    score: number | null;
    parts: Array<{ label: string; zoneLabel: string | null; note: string }>;
  } | null;
  gap: string | null;
  /** From the listing's size chart, when it has been imported and has one, or a shop's sizes. */
  bestSize: string | null;
  chips: string[];
  /** The user has already imported it, so their corrections are used. */
  imported: boolean;
  /** What to do next: a path on FitDNA. */
  action: { label: string; path: string };
}

export type ExtensionError = "signed_out" | "not_a_listing" | "bad_request" | "too_large" | "forbidden" | "failed";
