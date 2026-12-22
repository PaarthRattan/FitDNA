import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/extension/fit/route";
import { listingFit, type FitContext } from "@/lib/listings/fit";
import { listingFromPage, pageView, parsePageReading } from "./page";
import { toExtensionFit } from "./respond";
import { PAGE_TEXT_MAX, type PageReading } from "./types";

const URL_1 = "https://www.grailed.com/listings/54321098-wool-cardigan?ref=home";
const page = (over: Partial<PageReading> = {}): PageReading => ({
  url: URL_1,
  title: "Wool cardigan | Grailed",
  meta: { "og:title": "Margiela wool cardigan | Grailed", "og:url": "https://www.grailed.com/listings/54321098-wool-cardigan" },
  text: "Size: M\nCondition: Excellent\nPit to pit\t22 in\nShoulder\t17.5 in\nLength\t27 in\nSleeve\t25 in",
  data: "",
  ...over,
});
const context: FitContext = {
  body: {},
  references: [
    {
      id: "r1", title: "grey zip-up", category: "knit", zone: "ideal",
      measurements: { chest: { cm: 56, basis: "flat", source: "user" }, shoulder: { cm: 44.5, source: "user" } },
    },
  ],
};
const answer = (p: PageReading, ctx = context, importedId: string | null = null) => {
  const listing = listingFromPage(p)!;
  const { effective, retail } = pageView(listing, ctx);
  return toExtensionFit({ ...listing, effective, retail, fit: listingFit(effective, null, ctx), sellerRating: null, chartSize: null, importedId });
};

describe("parsePageReading", () => {
  it("keeps only known meta tags, as strings, and caps the text", () => {
    const read = parsePageReading({ url: URL_1, title: 5, text: "x".repeat(PAGE_TEXT_MAX + 10), meta: { "og:title": "A", "og:url": 3, secret: "no" } })!;
    expect(read.meta).toEqual({ "og:title": "A" });
    expect(read.title).toBe("");
    expect(read.text).toHaveLength(PAGE_TEXT_MAX);
  });

  it.each([null, [], "x", {}, { url: URL_1 }, { url: 1, text: "a" }])("refuses %j", (body) => {
    expect(parsePageReading(body)).toBeNull();
  });
});

describe("listingFromPage", () => {
  it("reads the seller's measurements, size, condition and kind from the page", () => {
    const { marketplace, canonicalUrl, effective } = listingFromPage(page())!;
    expect(marketplace).toBe("grailed");
    expect(canonicalUrl).toBe("https://www.grailed.com/listings/54321098");
    expect(effective).toMatchObject({ title: "Margiela wool cardigan", category: "knit", sizeLabel: "M", condition: "excellent" });
    expect(effective.measurements.chest).toEqual({ cm: 55.9, basis: "flat", source: "seller" });
    expect(effective.measurements.sleeve?.cm).toBe(63.5);
  });

  it("ignores meta tags left over from another listing", () => {
    const { effective } = listingFromPage(
      page({ title: "Denim jacket | Grailed", meta: { "og:title": "Old tee", "og:url": "https://www.grailed.com/listings/111", description: "Sleeve 9 in" }, text: "Pit to pit 23 in" }),
    )!;
    expect(effective.title).toBe("Denim jacket");
    expect(effective.category).toBe("jacket");
    expect(effective.measurements.sleeve).toBeUndefined();
  });

  it("is null off a listing page", () => {
    expect(listingFromPage(page({ url: "https://www.grailed.com/shop" }))).toBeNull();
    expect(listingFromPage(page({ url: "https://mail.example.com/listings/123" }))).toBeNull();
  });

  it("takes any shop's page that says it's a clothing product, and no other page", () => {
    const shop = (meta: PageReading["meta"], title: string) =>
      listingFromPage(page({ url: "https://www.a-shop.com/items/fleece-1?utm_source=x", title, meta, text: "Soft and warm" }));
    expect(shop({ "og:type": "product" }, "Fleece Jacket")).toMatchObject({
      marketplace: "other", site: "a-shop.com", canonicalUrl: "https://www.a-shop.com/items/fleece-1", effective: { category: "jacket" },
    });
    expect(shop({}, "Fleece Jacket")).toBeNull();
    expect(shop({ "og:type": "product" }, "Desk lamp")).toBeNull();
  });
});

describe("toExtensionFit", () => {
  it("gives the verdict, confidence, score and each part", () => {
    const fit = answer(page());
    expect(fit.prediction).toMatchObject({ zone: "ideal", zoneLabel: "IDEAL" });
    expect(fit.prediction!.confidence).toBeGreaterThan(0);
    expect(fit.prediction!.score).toBeGreaterThan(0);
    expect(fit.prediction!.parts).toHaveLength(4);
    expect(fit.prediction!.parts[0].note).toContain("grey zip-up");
    expect(fit.action).toEqual({ label: "Save to FitDNA", path: "/listings/new?url=https%3A%2F%2Fwww.grailed.com%2Flistings%2F54321098" });
    expect(answer(page(), context, "abc").action).toEqual({ label: "Open the fit map", path: "/search/abc" });
  });

  it("says what's missing when there's no prediction", () => {
    const none = answer(page({ text: "A lovely cardigan" }));
    expect(none.prediction).toBeNull();
    expect(none.gap).toContain("No measurements yet");
    expect(none.action.path).toContain("/listings/new?url=");
    expect(answer(page(), { body: {}, references: [] }).action).toEqual({ label: "Add a garment", path: "/passport/garments/new" });
  });
});

describe("a shop's product", () => {
  const PRODUCT = JSON.stringify({ "@type": "Product", name: "Grey Knit Sweater", offers: { price: 200, priceCurrency: "CAD" } });
  const retail = page({
    url: "https://www.ssense.com/en-ca/men/product/a-brand/grey-knit-sweater/12345678",
    title: "Grey Knit Sweater | SSENSE",
    meta: {},
    // About the model, not the garment.
    text: "Model wears a size M. Chest 90 cm",
    data: `<script type="application/ld+json">${PRODUCT}</script>
      <select><option>SELECT A SIZE</option><option>S</option><option>M - Only 1 remaining</option><option disabled>L - Sold Out</option></select>`,
  });

  it("gives the likely size with its stock, not the model's measurements", () => {
    const fit = answer(retail);
    expect(["S", "M", "L"]).toContain(fit.bestSize);
    expect(fit.chips[0]).toBe(`LIKELY SIZE ${fit.bestSize}`);
    expect(fit.chips[1]).toMatch(/IN STOCK|SOLD OUT/);
    expect(fit.prediction!.basis).toContain("typical measurements");
  });

  it("has no size to suggest without a passport", () => {
    expect(answer(retail, { body: {}, references: [] })).toMatchObject({ prediction: null, bestSize: null });
  });
});

describe("/api/extension/fit", () => {
  it("refuses anything but an extension, before looking at who's signed in", async () => {
    for (const origin of ["https://evil.example", "http://localhost:3000", "null", "https://chrome-extension.example"]) {
      const response = await POST(new Request("http://localhost/api/extension/fit", { method: "POST", headers: { origin }, body: "{}" }));
      expect(response.status).toBe(403);
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
    }
    expect((await POST(new Request("http://localhost/api/extension/fit", { method: "POST" }))).status).toBe(403);
  });
});
