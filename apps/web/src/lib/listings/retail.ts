import { recommendSize } from "@/lib/fit/engine";
import { genericMeasurements } from "@/lib/fit/generic-sizes";
import type { GarmentCategory, SizeChartRow, Stretch } from "@/lib/fit/types";
import type { FitContext } from "./fit";
import { dedupeSizes, normaliseSizeLabel, sameSize, type RetailSize } from "./sizes";

/**
 * Retail products (SSENSE, END.): one product in many sizes, with stock per size, and
 * usually no garment measurements. What FitDNA can say is which size is likely yours
 * and whether it's in stock:
 *
 * - from the brand's own size guide when the page has one. Those guides list BODY
 *   sizes ("Medium: chest 92-97 cm"), so they're compared with the user's body chest,
 *   which is what they're for. They're never treated as garment measurements, which
 *   is the rule for size charts elsewhere (src/lib/ai/tasks/listing-photos.ts);
 * - otherwise from typical garment measurements for each size the shop sells
 *   (fit/generic-sizes.ts), run through the fit engine, and labelled as an estimate.
 *
 * Pure, so it's unit-tested and runs on every read.
 */

// ---------------------------------------------------------------------------
// Stock per size from a size picker (SSENSE): <option>S - Only 2 remaining</option>,
// <option disabled>XXL - Sold Out</option>.
// ---------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };

function decode(html: string): string {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e: string) => ENTITIES[e])
    .replace(/\s+/g, " ")
    .trim();
}

const SOLD_OUT = /sold\s*out|out\s*of\s*stock|unavailable|notify\s*me/i;

/**
 * The sizes in the page's size picker, with stock. Empty when there's no picker. A
 * picker is a <select> named or labelled for size (`name="options[Size]"`, Shopify),
 * or one whose prompt says "Select a size" (SSENSE).
 */
export function readSizeOptions(html: string): RetailSize[] {
  for (const select of html.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/gi)) {
    const [opening, body] = [select[1], select[2]];
    const named = /\b(?:name|id|aria-label|data-name|data-option-name)\s*=\s*["'][^"']*\bsize\b[^"']*["']/i.test(opening.replace(/[[\]_-]/g, " "));
    const prompted = /<option[^>]*>\s*(?:select|choose)\s+(?:a\s+|your\s+)?size/i.test(body);
    if (body.length > 20_000 || !(named || prompted)) continue;
    const sizes: RetailSize[] = [];
    for (const option of body.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)) {
      const [attributes, label] = [option[1], decode(option[2])];
      if (/value\s*=\s*["']\s*["']/.test(attributes) || /^(?:select|choose)\b/i.test(label)) continue;
      const [name, note = ""] = label.split(/\s+[-–]\s+/, 2);
      const size = normaliseSizeLabel(name);
      if (size) sizes.push({ label: size, inStock: !/\bdisabled\b/i.test(attributes) && !SOLD_OUT.test(note) });
    }
    if (sizes.length > 0) return dedupeSizes(sizes);
  }
  return [];
}

// ---------------------------------------------------------------------------
// The brand's body size guide, from a markdown table (END.):
// |  | UK/US | … | Chest CM | Waist CM |
// | Medium | 36-38 | … | 92-97 | 77-88 |
// ---------------------------------------------------------------------------

export interface SizeGuideRow {
  label: string;
  chestMinCm: number;
  chestMaxCm: number;
}

const BODY_CHEST = { min: 60, max: 170 };
const MAX_GUIDE_ROWS = 15;

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

function chestRange(cell: string): [number, number] | null {
  const m = cell.match(/^(\d{2,3}(?:\.\d)?)\s*(?:(?:-|–|—|to)\s*(\d{2,3}(?:\.\d)?))?$/i);
  if (!m) return null;
  const min = Number(m[1]);
  const max = m[2] ? Number(m[2]) : min;
  return min <= max && min >= BODY_CHEST.min && max <= BODY_CHEST.max ? [min, max] : null;
}

/**
 * The first table whose header has a body chest column in cm. A header that talks
 * about pit-to-pit, half chest or the garment is a garment chart, so it's skipped:
 * those would need the garment comparison instead.
 */
export function readSizeGuide(markdown: string): SizeGuideRow[] | null {
  const lines = markdown.split("\n");
  for (let i = 0; i < lines.length - 2; i++) {
    if (!lines[i].trim().startsWith("|") || !/^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) continue;
    const header = cells(lines[i]);
    const column = header.findIndex((h) => /chest/i.test(h) && /\bcm\b|\(cm\)/i.test(h));
    if (column <= 0 || /pit|half|across|garment|flat/i.test(header[column])) continue;

    const rows: SizeGuideRow[] = [];
    for (let j = i + 2; j < lines.length && lines[j].trim().startsWith("|"); j++) {
      const row = cells(lines[j]);
      const label = normaliseSizeLabel(row[0] ?? "");
      const range = chestRange(row[column] ?? "");
      if (label && range && !rows.some((r) => r.label === label)) rows.push({ label, chestMinCm: range[0], chestMaxCm: range[1] });
    }
    const ordered = rows.every((r, k) => k === 0 || r.chestMinCm >= rows[k - 1].chestMinCm);
    if (rows.length >= 2 && ordered) return rows.slice(0, MAX_GUIDE_ROWS);
  }
  return null;
}

/** Stored guides (`listings.size_guide`), validated rather than trusted. */
export function readStoredGuide(value: unknown): SizeGuideRow[] | null {
  if (!Array.isArray(value)) return null;
  const rows = value.flatMap((v) => {
    if (typeof v !== "object" || v === null) return [];
    const { label, chest_min_cm: min, chest_max_cm: max } = v as Record<string, unknown>;
    const ok = typeof label === "string" && typeof min === "number" && typeof max === "number";
    return ok && min <= max && min >= BODY_CHEST.min && max <= BODY_CHEST.max ? [{ label, chestMinCm: min, chestMaxCm: max }] : [];
  });
  return rows.length >= 2 ? rows : null;
}

export function storedGuide(rows: SizeGuideRow[]): Array<{ label: string; chest_min_cm: number; chest_max_cm: number }> {
  return rows.map((r) => ({ label: r.label, chest_min_cm: r.chestMinCm, chest_max_cm: r.chestMaxCm }));
}

// ---------------------------------------------------------------------------
// The likely size
// ---------------------------------------------------------------------------

export interface RetailRecommendation {
  label: string;
  /** From the brand's size guide and the user's chest, or an estimate from typical measurements. */
  basis: "size_guide" | "estimated";
  /** Null when the shop's stock for that size isn't known. */
  inStock: boolean | null;
}

/** How far outside a guide's sizes a chest may be (cm) before the guide says nothing. */
const GUIDE_REACH_CM = 4;

const LETTER_RUN = ["XS", "S", "M", "L", "XL", "XXL"];

/**
 * The guide row whose chest range is nearest the user's chest. Between two rows (most
 * guides leave a 1 cm gap) the bigger size wins: a top that's a little roomy can be
 * worn, one that's tight can't.
 */
export function sizeFromGuide(guide: SizeGuideRow[], chestCm: number): string | null {
  let best: { label: string; distance: number } | null = null;
  for (const row of guide) {
    const distance = chestCm < row.chestMinCm ? row.chestMinCm - chestCm : chestCm > row.chestMaxCm ? chestCm - row.chestMaxCm : 0;
    if (!best || distance <= best.distance) best = { label: row.label, distance };
  }
  return best && best.distance <= GUIDE_REACH_CM ? best.label : null;
}

export function recommendRetailSize(input: {
  category: GarmentCategory | null;
  stretch: Stretch;
  sizes: RetailSize[];
  guide: SizeGuideRow[] | null;
  context: FitContext;
}): RetailRecommendation | null {
  const { category, stretch, sizes, guide, context } = input;
  const stock = (label: string) => sizes.find((s) => sameSize(s.label, label))?.inStock ?? null;
  const offered = (label: string) => sizes.find((s) => sameSize(s.label, label))?.label ?? label;

  const chest = context.body.chest?.cm;
  if (guide && chest !== undefined) {
    const label = sizeFromGuide(guide, chest);
    if (label) return { label: offered(label), basis: "size_guide", inStock: stock(label) };
  }

  if (!category) return null;
  const labels = sizes.length > 0 ? sizes.map((s) => s.label) : LETTER_RUN;
  const rows: SizeChartRow[] = labels.flatMap((label) => {
    const measurements = genericMeasurements(category, label);
    return measurements ? [{ label, measurements }] : [];
  });
  if (rows.length === 0) return null;
  const best = recommendSize({ body: context.body, references: context.references, candidate: { category, stretch, measurements: {} } }, rows);
  if (!best?.prediction.overall) return null;
  return { label: best.label, basis: "estimated", inStock: stock(best.label) };
}
