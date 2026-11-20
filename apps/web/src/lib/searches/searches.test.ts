import { describe, expect, it } from "vitest";
import type { BodyMeasurements } from "@/lib/fit/types";
import { estimateCard } from "./estimate";
import { parseSavedSearchForm } from "./parse";
import { matchesSearch, pickFullReads, type SearchFilters } from "./pick";
import { readSearchResults, type SearchCard } from "./results";
import { searchCurrency, searchUrl } from "./sites";

/*
 * Fixtures follow the structure each site's results had through Firecrawl on
 * 2026-11-19 (the X1 spike), with made-up products and no seller names.
 */

const EBAY = String.raw`## Results

- [![Example Brand Men's L Black Shell Jacket Image 1 of 4](https://i.ebayimg.com/images/g/abc/s-l500.webp)](https://www.ebay.com/itm/336902481029?_skw=shell+jacket&itmmeta=X&hash=item1)

[watch Example Brand Men's L Black Shell Jacket](https://www.ebay.com/myb/WatchListAdd?item=336902481029&pt=null)

[Example Brand Men's L Black Shell JacketOpens in a new window or tab](https://www.ebay.com/itm/336902481029?_skw=shell+jacket)

Size L · Example Brand

Pre-Owned

$125.00

or Best Offer

+$6.32 delivery

- [![Example Brand Wool Trousers Size 32 Image 1 of 3](https://i.ebayimg.com/images/g/def/s-l500.webp)](https://www.ebay.com/itm/800935150188?_skw=x)

Size 32 · Example Brand

$40.00

- [![Example Brand Fleece Jacket Men's M Image 1 of 2](https://i.ebayimg.com/images/g/ghi/s-l500.webp)](https://www.ebay.com/itm/336830696511)

Size M · Example Brand

C $89.99

[Shop on eBay](https://ebay.com/itm/123456?itmmeta=x)
`;

const GRAILED = String.raw`Saved Searches

[![Example Brand Size L Grey Hoodie Jacket](https://media-assets.grailed.com/prd/listing/1/abc?)\\
\\
about 5 hours ago\\
\\
(21 days)\\
\\
Example Brand\\
\\
l\\
\\
Size L Grey Hoodie Jacket](https://www.grailed.com/listings/110513437-example-hoodie-jacket?g_aidx=x&g_aqid=y)

$165$22827% off

[![Example Brand Stingray Jacket](https://media-assets.grailed.com/prd/listing/temp/e4?)\\
\\
2 days ago\\
\\
Example Brand\\
\\
m\\
\\
2010s Stingray Jacket](https://www.grailed.com/listings/110524899-example-stingray-jacket?g_aidx=x)

$295
`;

const SSENSE = String.raw`Showing results for 'EXAMPLE BRAND'

[![Example Brand - Green Organic Cotton Hoodie](https://img.ssensemedia.com/image/upload/b_white/262828M202008_1.jpg)\\
**Example BrandGreen Organic Cotton Hoodie** \\
\\
$640](https://www.ssense.com/en-ca/men/product/example-brand/green-organic-cotton-hoodie/19363071)

[![Example Brand - Black Nylon Jacket](https://img.ssensemedia.com/image/upload/b_white/262828M180012_1.jpg)\\
**Example BrandBlack Nylon Jacket** \\
\\
$1,350](https://www.ssense.com/en-ca/men/product/example-brand/black-nylon-jacket/19362491)
`;

const END = String.raw`1 - 36 out
of 169 results

01. [![ABC](https://www.endclothing.com/cdn/shop/files/9709.jpg?v=1&width=2100)](https://www.endclothing.com/en-ca/products/example-ghost-hooded-jacket-l1s154100037-v0098)[![Example Ghost Hooded Jacket](https://www.endclothing.com/cdn/shop/files/79d8.jpg)](https://www.endclothing.com/en-ca/products/example-ghost-hooded-jacket-l1s154100037-v0098)

    Large

    Medium

    XLarge

    ### Example Ghost Hooded Jacket

    Dark Beige

    $1,409

    [Navigate to: Example Ghost Hooded Jacket - Dark Beige](https://www.endclothing.com/en-ca/products/example-ghost-hooded-jacket-l1s154100037-v0098)

02. [![Example Plush Turtleneck Jumper](https://www.endclothing.com/cdn/shop/files/odon.jpg)](https://www.endclothing.com/en-ca/products/example-plush-turtleneck-jumper-l2s1)

    Small

    ### Example Plush Turtleneck Jumper

    $690
`;

describe("searchUrl", () => {
  it.each([
    [{ marketplace: "ebay", domain: "ebay.ca", department: null, query: "arc'teryx beta" }, "https://www.ebay.ca/sch/i.html?_nkw=arc%27teryx+beta&_sop=10"],
    [{ marketplace: "grailed", domain: "grailed.com", department: null, query: "beta lt" }, "https://www.grailed.com/shop?query=beta+lt"],
    [{ marketplace: "ssense", domain: "ssense.com", department: "women", query: "stone island" }, "https://www.ssense.com/en-ca/women?q=stone+island"],
    [{ marketplace: "end", domain: "endclothing.com", department: null, query: "stone island" }, "https://www.endclothing.com/search?q=stone+island"],
  ] as const)("%o", (spec, url) => expect(searchUrl(spec, "CA")).toBe(url));

  it("knows what a bare dollar means on each site", () => {
    expect(searchCurrency({ marketplace: "ebay", domain: "ebay.com" }, "CA")).toBe("USD");
    expect(searchCurrency({ marketplace: "ebay", domain: "ebay.ca" }, "CA")).toBe("CAD");
    expect(searchCurrency({ marketplace: "grailed", domain: "grailed.com" }, "CA")).toBe("USD");
    expect(searchCurrency({ marketplace: "end", domain: "endclothing.com" }, "CA")).toBe("CAD");
  });
});

describe("readSearchResults", () => {
  it("reads eBay cards: title, the size line, price, and a C $ price as CAD", () => {
    const cards = readSearchResults("ebay", EBAY, "USD");
    expect(cards.map((c) => c.canonicalUrl)).toEqual([
      "https://www.ebay.com/itm/336902481029",
      "https://www.ebay.com/itm/800935150188",
      "https://www.ebay.com/itm/336830696511",
    ]);
    expect(cards[0]).toMatchObject({ title: "Example Brand Men's L Black Shell Jacket", sizeLabel: "L", price: 125, currency: "USD", sizes: [] });
    expect(cards[0].imageUrl).toBe("https://i.ebayimg.com/images/g/abc/s-l500.webp");
    expect(cards[1]).toMatchObject({ sizeLabel: "32", price: 40 });
    expect(cards[2]).toMatchObject({ sizeLabel: "M", price: 89.99, currency: "CAD" });
  });

  it("reads Grailed cards: the size line before the title, the current price", () => {
    const cards = readSearchResults("grailed", GRAILED, "USD");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({
      canonicalUrl: "https://www.grailed.com/listings/110513437",
      title: "Example Brand Size L Grey Hoodie Jacket",
      sizeLabel: "L",
      price: 165,
      currency: "USD",
    });
    expect(cards[1]).toMatchObject({ sizeLabel: "M", price: 295 });
  });

  it("reads SSENSE cards: the photo's alt text as the title, the price inside the link", () => {
    const cards = readSearchResults("ssense", SSENSE, "CAD");
    expect(cards).toEqual([
      expect.objectContaining({ title: "Example Brand - Green Organic Cotton Hoodie", price: 640, currency: "CAD", sizeLabel: null }),
      expect.objectContaining({ title: "Example Brand - Black Nylon Jacket", price: 1350 }),
    ]);
  });

  it("reads END. cards, with the sizes in stock", () => {
    const cards = readSearchResults("end", END, "CAD");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({
      canonicalUrl: "https://www.endclothing.com/products/example-ghost-hooded-jacket-l1s154100037-v0098",
      title: "Example Ghost Hooded Jacket",
      price: 1409,
      sizes: ["M", "L", "XL"],
    });
    expect(cards[1]).toMatchObject({ sizes: ["S"], price: 690 });
  });

  it("falls back to the size in a resale title", () => {
    const md = "- [![Example Brand Beta Jacket Men's Size M new Image 1 of 4](https://i.ebayimg.com/x.webp)](https://www.ebay.com/itm/336833502916)\n\n$259.00";
    expect(readSearchResults("ebay", md, "USD")[0]).toMatchObject({ sizeLabel: "M", price: 259 });
  });

  it("ignores links to other sites and pages that aren't listings", () => {
    expect(readSearchResults("grailed", EBAY, "USD")).toEqual([]);
    expect(readSearchResults("ebay", "[Popular](https://www.ebay.com/sch/i.html?_nkw=x) $5", "USD")).toEqual([]);
  });
});

const card = (over: Partial<SearchCard>): SearchCard => ({
  canonicalUrl: "https://www.grailed.com/listings/1",
  title: "Shell jacket",
  price: 100,
  currency: "USD",
  sizeLabel: null,
  sizes: [],
  imageUrl: null,
  ...over,
});

describe("matchesSearch and pickFullReads", () => {
  const filters: SearchFilters = { category: "jacket", sizeLabels: ["M", "L"], maxPrice: 200 };

  it("keeps cards in the sizes and price, and drops what's out of scope or another kind", () => {
    expect(matchesSearch(card({ sizeLabel: "L" }), filters)).toBe(true);
    expect(matchesSearch(card({ sizeLabel: "Large" }), filters)).toBe(true);
    expect(matchesSearch(card({ sizeLabel: "XL" }), filters)).toBe(false);
    expect(matchesSearch(card({ price: 250 }), filters)).toBe(false);
    expect(matchesSearch(card({ title: "Wool trousers", sizeLabel: "M" }), filters)).toBe(false);
    expect(matchesSearch(card({ title: "Cotton tee", sizeLabel: "M" }), filters)).toBe(false);
    // Unknown size or price doesn't rule a card out.
    expect(matchesSearch(card({ price: null }), filters)).toBe(true);
    expect(matchesSearch(card({ sizes: ["S", "XL"] }), filters)).toBe(false);
    expect(matchesSearch(card({ sizes: ["S", "L"] }), filters)).toBe(true);
  });

  it("reads cards that confirm a wanted size first, at most two", () => {
    const cards = [card({ canonicalUrl: "a" }), card({ canonicalUrl: "b", sizeLabel: "M" }), card({ canonicalUrl: "c", sizes: ["L"] })];
    expect(pickFullReads(cards, filters).map((c) => c.canonicalUrl)).toEqual(["b", "c"]);
    expect(pickFullReads(cards, { ...filters, sizeLabels: [] }, 3).map((c) => c.canonicalUrl)).toEqual(["b", "c", "a"]);
  });
});

const form = (fields: Record<string, string | string[]>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const one of [v].flat()) fd.append(k, one);
  return fd;
};

describe("parseSavedSearchForm", () => {
  it("reads a full search", () => {
    const parsed = parseSavedSearchForm(
      form({ marketplace: "ebay", domain: "ebay.com", query: "  arc'teryx   beta ", category: "jacket", sizes: ["M", "L", "ZZ"], maxPrice: "$250", interval: "12" }),
    );
    expect(parsed).toEqual({
      ok: true,
      value: {
        marketplace: "ebay",
        domain: "ebay.com",
        department: null,
        query: "arc'teryx beta",
        category: "jacket",
        sizeLabels: ["M", "L"],
        maxPrice: 250,
        intervalHours: 12,
      },
    });
  });

  it("uses each site's only store, and needs a department for SSENSE", () => {
    expect(parseSavedSearchForm(form({ marketplace: "grailed", domain: "ebay.ca", query: "x" }))).toMatchObject({
      ok: true,
      value: { domain: "grailed.com", intervalHours: 24 },
    });
    expect(parseSavedSearchForm(form({ marketplace: "ssense", query: "x" }))).toMatchObject({ ok: false, errors: { department: expect.any(String) } });
    expect(parseSavedSearchForm(form({ marketplace: "ssense", department: "women", query: "x" }))).toMatchObject({
      ok: true,
      value: { domain: "ssense.com", department: "women" },
    });
  });

  it("says what's wrong", () => {
    const parsed = parseSavedSearchForm(form({ marketplace: "depop", query: "", maxPrice: "cheap", interval: "1" }));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(Object.keys(parsed.errors).sort()).toEqual(["interval", "marketplace", "maxPrice", "query"]);
  });
});

describe("estimateCard", () => {
  const context = { body: { chest: { cm: 100, confidence: 60 } } as BodyMeasurements, references: [] };

  it("estimates a resale card from its size", () => {
    const e = estimateCard(card({ title: "Shell jacket", sizeLabel: "M" }), null, context);
    expect(e).toMatchObject({ category: "jacket", sizeLabel: "M" });
    expect(e.overall).not.toBeNull();
    expect(e.score).not.toBeNull();
  });

  it("picks the likely size among a retail card's sizes", () => {
    const e = estimateCard(card({ title: "Ghost hooded jacket", sizes: ["S", "M", "L", "XL"] }), null, context);
    expect(e.sizeLabel).not.toBeNull();
    expect(["S", "M", "L", "XL"]).toContain(e.sizeLabel);
  });

  it("gives nothing without a garment type or a size", () => {
    expect(estimateCard(card({ title: "Something nice", sizeLabel: "M" }), null, context).overall).toBeNull();
    expect(estimateCard(card({ title: "Shell jacket" }), null, context)).toMatchObject({ overall: null, sizeLabel: null });
    expect(estimateCard(card({ title: "Something nice", sizeLabel: "M" }), "knit", context).overall).not.toBeNull();
  });
});
