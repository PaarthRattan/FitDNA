import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/cron/scheduled/route";
import { toNews, type ListingSummary } from "@/lib/db/listings";
import { effectiveListing, listingFit } from "./fit";
import { alertState, dailyPrices, parseTarget, scoreHistory, summarisePrices, type PriceAlert } from "./prices";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const seen = (observed_at: string, price: number, currency = "USD") => ({ observed_at, price, currency });

describe("dailyPrices", () => {
  it("keeps the last price of each day, oldest first", () => {
    const points = dailyPrices(
      [seen("2026-12-20T18:00:00Z", 90), seen("2026-12-19T08:00:00Z", 100), seen("2026-12-20T09:00:00Z", 95)],
      "USD",
      NOW,
    );
    expect(points).toEqual([
      { day: "2026-12-19", price: 100 },
      { day: "2026-12-20", price: 90 },
    ]);
  });

  it("ignores other currencies and prices older than 90 days", () => {
    expect(dailyPrices([seen("2026-12-20T18:00:00Z", 90, "CAD"), seen("2026-09-01T18:00:00Z", 90)], "USD", NOW)).toEqual([]);
    expect(dailyPrices([seen("2026-12-20T18:00:00Z", 90)], null, NOW)).toEqual([]);
  });
});

describe("scoreHistory", () => {
  const days = (...prices: number[]) => prices.map((price, i) => ({ day: `2026-12-${10 + i}`, price }));

  it("needs five days and at least one price change", () => {
    expect(scoreHistory(days(100, 100, 90, 90))).toBeNull();
    expect(scoreHistory(days(100, 100, 100, 100, 100, 100))).toBeNull();
    expect(scoreHistory(days(100, 100, 100, 100, 80))).toEqual([100, 100, 100, 100, 80]);
  });

  it("raises the Purchase Confidence Score when the price is below its usual level", () => {
    const listing = effectiveListing({ title: "Knit", size_label: "M", condition: "good", seller_rating: null }, [], {
      title: null, category: "knit", size_label: null, stretch: null, chest_cm: 56, chest_basis: "flat",
      shoulder_cm: null, length_cm: null, sleeve_cm: null, cleared: [],
    });
    const context = { body: { chest: { cm: 98, confidence: 60 } }, references: [] };
    const score = (price: number, history: number[] | null) => listingFit(listing, null, context, { price, history }).score!;
    const without = score(60, null);
    const cheap = score(60, [100, 100, 100, 100, 60]);
    expect(without.components.find((c) => c.key === "price")!.value).toBeNull();
    expect(cheap.components.find((c) => c.key === "price")!.value).toBe(90);
    expect(cheap.score!).toBeGreaterThan(score(140, [100, 100, 100, 100, 140]).score!);
  });
});

describe("summarisePrices", () => {
  it("lists only the days the price changed, with the latest low and high", () => {
    const summary = summarisePrices([
      { day: "2026-12-18", price: 100 },
      { day: "2026-12-19", price: 100 },
      { day: "2026-12-20", price: 80 },
      { day: "2026-12-21", price: 80 },
    ])!;
    expect(summary.changes.map((c) => c.day)).toEqual(["2026-12-18", "2026-12-20"]);
    expect(summary.low.day).toBe("2026-12-21");
    expect(summary.high.day).toBe("2026-12-19");
    expect(summarisePrices([])).toBeNull();
  });
});

describe("alertState", () => {
  const alert = (over: Partial<PriceAlert> = {}): PriceAlert => ({
    startPrice: 100, currency: "USD", targetPrice: null, startedAt: "2026-12-01T00:00:00Z", ...over,
  });
  const at = (price: number | null, over = {}) => ({ price, currency: price === null ? null : "USD", gone: false, ...over });

  it("is hit by any drop, or only by the target when there is one", () => {
    expect(alertState(alert(), at(100), NOW)).toBe("watching");
    expect(alertState(alert(), at(99.99), NOW)).toBe("hit");
    expect(alertState(alert({ targetPrice: 80 }), at(90), NOW)).toBe("watching");
    expect(alertState(alert({ targetPrice: 80 }), at(80), NOW)).toBe("hit");
  });

  it("never compares across currencies, and waits when the price is unknown", () => {
    expect(alertState(alert(), at(50, { currency: "CAD" }), NOW)).toBe("watching");
    expect(alertState(alert(), at(null), NOW)).toBe("watching");
  });

  it("ends after 90 days, though a drop already seen still shows", () => {
    const old = alert({ startedAt: "2026-09-01T00:00:00Z" });
    expect(alertState(old, at(100), NOW)).toBe("ended");
    expect(alertState(old, at(90), NOW)).toBe("hit");
  });

  it("says when the listing is gone, even if it was cheap", () => {
    expect(alertState(alert(), at(50, { gone: true }), NOW)).toBe("gone");
  });
});

describe("parseTarget", () => {
  it.each([
    ["", null],
    ["80", 80],
    ["$79.50", 79.5],
    ["79,50", 79.5],
    ["1,200", 1200],
  ])("reads %j", (raw, target) => {
    expect(parseTarget(raw, 2000)).toEqual({ ok: true, target });
  });

  it.each(["abc", "0", "-5", "80 or so", "1.234", "100", "120"])("refuses %j when it costs 100", (raw) => {
    expect(parseTarget(raw, 100)).toMatchObject({ ok: false });
  });
});

describe("the scheduler route, which runs price checks", () => {
  beforeEach(() => vi.stubEnv("SCHEDULED_SCRAPING_ENABLED", "false"));
  afterEach(() => vi.unstubAllEnvs());
  const call = (authorization?: string) =>
    GET(new Request("http://localhost/api/cron/scheduled", { headers: authorization ? { authorization } : {} }));

  it("refuses everyone when no secret is set", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await call()).status).toBe(401);
    expect((await call("Bearer ")).status).toBe(401);
    expect((await call("Bearer undefined")).status).toBe(401);
  });

  it("needs the right secret, and does nothing while switched off", async () => {
    vi.stubEnv("CRON_SECRET", "a-long-enough-secret");
    expect((await call("Bearer wrong")).status).toBe(401);
    const response = await call("Bearer a-long-enough-secret");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "disabled" });
  });
});

describe("toNews", () => {
  const alert: PriceAlert = { startPrice: 100, currency: "USD", targetPrice: null, startedAt: "2026-12-20T00:00:00Z" };
  const listing = (over: object = {}) => ({ id: "l1", price: 80, currency: "USD", gone: false, alert, ...over }) as unknown as ListingSummary;
  const note = (id: string, kind = "price_drop", size_label: string | null = null) => ({ id, kind, listing_id: "l1", size_label, seen_at: null });
  const kinds = (rows: ReturnType<typeof note>[], l: ListingSummary) => toNews(rows, new Map([[l.id, l]])).map((n) => n.id);

  it("shows restocks, and each listing's latest price drop once", () => {
    expect(kinds([note("a"), note("b", "restock", "M"), note("c")], listing())).toEqual(["a", "b"]);
  });

  it("drops a price drop that no longer holds", () => {
    expect(kinds([note("a")], listing({ price: 100 }))).toEqual([]);
    expect(kinds([note("a")], listing({ gone: true }))).toEqual([]);
    expect(kinds([note("a")], listing({ alert: null }))).toEqual([]);
  });

  it("leaves new search hits to their own section", () => {
    expect(kinds([note("a", "new_hit")], listing())).toEqual([]);
  });
});
