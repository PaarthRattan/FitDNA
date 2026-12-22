import { MIN_PRICE_HISTORY } from "@/lib/fit/constants";
import { PRICE_HISTORY_DAYS } from "./constants";

/**
 * What a listing's recorded prices say: its own history (for the page and the Purchase
 * Confidence Score) and whether a user's price alert has been hit. Pure, so it's
 * unit-tested and runs on every read; nothing here is stored.
 */

const DAY_MS = 24 * 3600 * 1000;

export interface PriceObservation {
  price: number;
  currency: string;
  observed_at: string;
}

export interface PricePoint {
  /** YYYY-MM-DD, UTC. */
  day: string;
  price: number;
}

/**
 * One price per day (the last one seen), oldest first, in one currency, over the last
 * 90 days. One per day so that a listing several people import on the same day doesn't
 * count that day's price several times.
 */
export function dailyPrices(observations: readonly PriceObservation[], currency: string | null, now = Date.now()): PricePoint[] {
  const since = now - PRICE_HISTORY_DAYS * DAY_MS;
  const byDay = new Map<string, number>();
  const sorted = observations
    .filter((o) => o.currency === currency && Date.parse(o.observed_at) >= since)
    .sort((a, b) => Date.parse(a.observed_at) - Date.parse(b.observed_at));
  for (const o of sorted) byDay.set(new Date(o.observed_at).toISOString().slice(0, 10), o.price);
  return [...byDay].map(([day, price]) => ({ day, price }));
}

/**
 * The prices the score may compare with, or null when they say nothing yet: too few
 * days, or a price that has never moved (which would only drag every score to the middle).
 */
export function scoreHistory(points: readonly PricePoint[]): number[] | null {
  const prices = points.map((p) => p.price);
  return prices.length >= MIN_PRICE_HISTORY && new Set(prices).size > 1 ? prices : null;
}

export interface PriceSummary {
  low: PricePoint;
  high: PricePoint;
  /** Only the days the price changed, starting with the first price seen. */
  changes: PricePoint[];
  days: number;
}

export function summarisePrices(points: readonly PricePoint[]): PriceSummary | null {
  if (points.length === 0) return null;
  return {
    // The most recent day at that price, which is the useful one to know.
    low: points.reduce((a, b) => (b.price <= a.price ? b : a)),
    high: points.reduce((a, b) => (b.price >= a.price ? b : a)),
    changes: points.filter((p, i) => i === 0 || p.price !== points[i - 1].price),
    days: points.length,
  };
}

export interface PriceAlert {
  startPrice: number;
  currency: string;
  targetPrice: number | null;
  startedAt: string;
}

/** `gone` is no longer for sale, `hit` is cheap enough, `ended` has run its 90 days. */
export type AlertState = "gone" | "hit" | "ended" | "watching";

export function alertState(
  alert: PriceAlert,
  listing: { price: number | null; currency: string | null; gone: boolean },
  now = Date.now(),
): AlertState {
  if (listing.gone) return "gone";
  if (listing.price !== null && listing.currency === alert.currency) {
    const hit = alert.targetPrice !== null ? listing.price <= alert.targetPrice : listing.price < alert.startPrice;
    if (hit) return "hit";
  }
  return now - Date.parse(alert.startedAt) > PRICE_HISTORY_DAYS * DAY_MS ? "ended" : "watching";
}

/** Largest price the database column holds. */
const MAX_PRICE = 99_999_999.99;

/** The optional target on the alert form. Blank means "any drop". */
export function parseTarget(raw: string, current: number): { ok: true; target: number | null } | { ok: false; message: string } {
  const text = raw.trim().replace(/^[^\d.,-]+/, "").replace(/,(?=\d{3}(?:\D|$))/g, "").replace(",", ".");
  if (raw.trim() === "") return { ok: true, target: null };
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return { ok: false, message: "Enter a price, like 80 or 79.50, or leave it blank for any drop." };
  const target = Number(text);
  if (target <= 0 || target > MAX_PRICE) return { ok: false, message: "Enter a price above zero." };
  if (target >= current) return { ok: false, message: "It already costs that or less. Enter a lower price, or leave it blank for any drop." };
  return { ok: true, target };
}
