import { describe, expect, it } from "vitest";
import type { BodyMeasurements, ReferenceGarment } from "@/lib/fit/types";
import { availability, readJsonLdProduct } from "./jsonld";
import { pageVerdict, readListingPage, stripShopName, stripShopNoise, type PageInput } from "./page";
import { readSizeGuide, readSizeOptions, readStoredGuide, recommendRetailSize, sizeFromGuide, type SizeGuideRow } from "./retail";
import { normaliseSizeLabel, readStoredSizes } from "./sizes";

/*
 * Fixtures are trimmed copies of the structure SSENSE and END. product pages had on
 * 2026-11-19 (the X1 spike), with made-up products.
 */

const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

/** END.: a Shopify ProductGroup, one variant per size. */
const END_HTML = `<html><head>
${ld({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [] })}
${ld({
  "@context": "http://schema.org/",
  "@type": "ProductGroup",
  name: "Arc Light Shell Jacket",
  brand: { "@type": "Brand", name: "Example Brand" },
  hasVariant: ["XLarge", "Large", "Medium", "XXLarge"].map((size, i) => ({
    "@type": "Product",
    name: `Arc Light Shell Jacket - ${size}`,
    image: "https://www.endclothing.com/cdn/shop/files/abc123.jpg?v=1&width=1920",
    offers: {
      "@type": "Offer",
      availability: i === 3 ? "http://schema.org/OutOfStock" : "http://schema.org/InStock",
      price: "2599.00",
      priceCurrency: "CAD",
    },
  })),
})}
</head><body></body></html>`;

const END_MARKDOWN = `## Arc Light Shell Jacket

Sizing

Model is 6ft/1.82m, with a 35.5"/90cm chest, a 31"/79cm waist, and is wearing a size Large

## Example Brand size guide

|  | UK/US | Eu/It | Neck CM | Chest CM | Waist CM |
| --- | --- | --- | --- | --- | --- |
| X-Small | 32 | 40-42 | 36 | 80-85 | 65-76 |
| Small | 34 | 44 | 37-38 | 86-91 | 71-82 |
| Medium | 36-38 | 46-48 | 39 | 92-97 | 77-88 |
| Large | 40 | 50 | 40-41 | 98-103 | 81-94 |
| X-Large | 42 | 52-54 | 42 | 104-110 | 88-101 |
| XX-Large | 44 | 56 | 43-44 | 111-118 | 94-109 |
`;

/** SSENSE: one Offer in JSON-LD; stock per size only in the size picker. */
const SSENSE_HTML = `${ld({
  "@context": "https://schema.org",
  "@type": "Product",
  name: "Black Nylon Jacket",
  brand: { "@type": "Brand", name: "Example Brand" },
  offers: { "@type": "Offer", price: 1350, priceCurrency: "CAD", availability: "https://schema.org/InStock" },
  image: "https://img.ssensemedia.com/images/__IMAGE_PARAMS__/123_1/example.jpg",
})}
<select id="pdpSizeDropdown"><option value="" disabled="" selected="">SELECT A SIZE</option>
<option value="43">S - Only 2 remaining</option><option value="44">M - Only 4 remaining</option>
<option value="45">L</option><option value="46">XL - Only 3 remaining</option>
<option value="222" disabled="">XXL - Sold Out</option></select>
<select name="country"><option value="af">Afghanistan</option></select>`;

const body = (chest: number): BodyMeasurements => ({ chest: { cm: chest, confidence: 60 } });

describe("normaliseSizeLabel", () => {
  it.each([
    ["XLarge", "XL"],
    ["X-Large", "XL"],
    ["Extra Large", "XL"],
    ["xx-large", "XXL"],
    ["2XL", "XXL"],
    ["Medium", "M"],
    ["X-Small", "XS"],
    ["  48 ", "48"],
    ["IT 50", "IT 50"],
  ])("%s → %s", (raw, label) => expect(normaliseSizeLabel(raw)).toBe(label));

  it("ignores blanks", () => expect(normaliseSizeLabel("   ")).toBeNull());
});

describe("readJsonLdProduct", () => {
  it("reads END.'s variants as sizes with stock", () => {
    const product = readJsonLdProduct(END_HTML)!;
    expect(product).toMatchObject({ name: "Arc Light Shell Jacket", brand: "Example Brand", price: 2599, currency: "CAD", inStock: true });
    expect(product.sizes).toEqual([
      { label: "XL", inStock: true },
      { label: "L", inStock: true },
      { label: "M", inStock: true },
      { label: "XXL", inStock: false },
    ]);
    expect(product.images).toEqual(["https://www.endclothing.com/cdn/shop/files/abc123.jpg?v=1&width=1920"]);
  });

  it("reads a single product, and drops SSENSE's template photo URL", () => {
    expect(readJsonLdProduct(SSENSE_HTML)).toMatchObject({ name: "Black Nylon Jacket", price: 1350, currency: "CAD", images: [], sizes: [] });
  });

  it("finds products inside @graph and arrays, and survives broken blocks", () => {
    const html = `<script type="application/ld+json">{ "@type": "Product", broken</script>${ld({
      "@graph": [{ "@type": "WebPage" }, { "@type": ["Product", "Thing"], name: "Overshirt", offers: [{ price: "120.50", priceCurrency: "USD" }] }],
    })}`;
    expect(readJsonLdProduct(html)).toMatchObject({ name: "Overshirt", price: 120.5, currency: "USD" });
  });

  it("returns null without product data, and never trusts odd values", () => {
    expect(readJsonLdProduct("<html></html>")).toBeNull();
    const odd = readJsonLdProduct(ld({ "@type": "Product", name: 42, offers: { price: "free", priceCurrency: "dollars" }, image: "javascript:alert(1)" }))!;
    expect(odd).toMatchObject({ name: null, price: null, currency: null, images: [] });
  });

  it("maps schema.org availability", () => {
    expect(availability("https://schema.org/InStock")).toBe(true);
    expect(availability("LimitedAvailability")).toBe(true);
    expect(availability("http://schema.org/SoldOut")).toBe(false);
    expect(availability("PreOrder")).toBe(false);
    expect(availability("whatever")).toBeNull();
  });
});

describe("readSizeOptions", () => {
  it("reads SSENSE's size picker, not other selects", () => {
    expect(readSizeOptions(SSENSE_HTML)).toEqual([
      { label: "S", inStock: true },
      { label: "M", inStock: true },
      { label: "L", inStock: true },
      { label: "XL", inStock: true },
      { label: "XXL", inStock: false },
    ]);
  });

  it("is empty without a size picker", () => {
    expect(readSizeOptions('<select><option value="ca">Canada</option></select>')).toEqual([]);
  });
});

describe("readSizeGuide", () => {
  it("reads the body chest column of a brand size guide", () => {
    expect(readSizeGuide(END_MARKDOWN)).toEqual([
      { label: "XS", chestMinCm: 80, chestMaxCm: 85 },
      { label: "S", chestMinCm: 86, chestMaxCm: 91 },
      { label: "M", chestMinCm: 92, chestMaxCm: 97 },
      { label: "L", chestMinCm: 98, chestMaxCm: 103 },
      { label: "XL", chestMinCm: 104, chestMaxCm: 110 },
      { label: "XXL", chestMinCm: 111, chestMaxCm: 118 },
    ]);
  });

  it("skips garment charts and tables without a chest in cm", () => {
    expect(readSizeGuide("| Size | Pit to pit CM |\n| --- | --- |\n| M | 56 |\n| L | 59 |")).toBeNull();
    expect(readSizeGuide("| Size | Chest IN |\n| --- | --- |\n| M | 38-40 |\n| L | 40-42 |")).toBeNull();
    expect(readSizeGuide("Model is 6ft with a 90cm chest")).toBeNull();
  });

  it("rejects implausible or out-of-order rows", () => {
    expect(readSizeGuide("| | Chest CM |\n| --- | --- |\n| M | 9-10 |\n| L | 11-12 |")).toBeNull();
    expect(readSizeGuide("| | Chest CM |\n| --- | --- |\n| L | 98-103 |\n| M | 92-97 |")).toBeNull();
  });

  it("round-trips through storage, and rejects junk", () => {
    expect(readStoredGuide([{ label: "M", chest_min_cm: 92, chest_max_cm: 97 }, { label: "L", chest_min_cm: 98, chest_max_cm: 103 }])).toHaveLength(2);
    expect(readStoredGuide([{ label: "M", chest_min_cm: 99, chest_max_cm: 97 }, "x"])).toBeNull();
    expect(readStoredGuide("nope")).toBeNull();
    expect(readStoredSizes([{ label: "XLarge", in_stock: true }, { label: 3, in_stock: true }, null])).toEqual([{ label: "XL", inStock: true }]);
  });
});

const GUIDE: SizeGuideRow[] = readSizeGuide(END_MARKDOWN)!;

describe("sizeFromGuide", () => {
  it("picks the row the chest falls in", () => expect(sizeFromGuide(GUIDE, 95)).toBe("M"));
  it("picks the bigger size between two rows", () => expect(sizeFromGuide(GUIDE, 97.5)).toBe("L"));
  it("says nothing for a chest far outside the guide", () => {
    expect(sizeFromGuide(GUIDE, 70)).toBeNull();
    expect(sizeFromGuide(GUIDE, 121)).toBe("XXL");
    expect(sizeFromGuide(GUIDE, 123)).toBeNull();
  });
});

describe("recommendRetailSize", () => {
  const sizes = [
    { label: "M", inStock: true },
    { label: "L", inStock: false },
  ];

  it("uses the brand's guide with the user's chest, and reports stock", () => {
    const rec = recommendRetailSize({ category: "jacket", stretch: "none", sizes, guide: GUIDE, context: { body: body(100), references: [] } });
    expect(rec).toEqual({ label: "L", basis: "size_guide", inStock: false });
  });

  it("falls back to typical measurements for the sizes on sale", () => {
    const rec = recommendRetailSize({ category: "jacket", stretch: "none", sizes, guide: null, context: { body: body(96), references: [] } });
    expect(rec).toMatchObject({ label: "M", basis: "estimated", inStock: true });
  });

  it("uses a reference garment when there's no body measurement", () => {
    const reference: ReferenceGarment = {
      id: "r1",
      title: "Favourite shell",
      category: "jacket",
      zone: "ideal",
      measurements: { chest: { cm: 120, basis: "circumference", source: "user" }, shoulder: { cm: 49, source: "user" } },
    };
    const rec = recommendRetailSize({ category: "jacket", stretch: "none", sizes: [], guide: GUIDE, context: { body: {}, references: [reference] } });
    expect(rec).toMatchObject({ label: "L", basis: "estimated", inStock: null });
  });

  it("gives nothing without a category or anything to compare with", () => {
    expect(recommendRetailSize({ category: null, stretch: "none", sizes, guide: null, context: { body: body(96), references: [] } })).toBeNull();
    expect(recommendRetailSize({ category: "tee", stretch: "none", sizes, guide: GUIDE, context: { body: {}, references: [] } })).toBeNull();
  });
});

describe("readListingPage", () => {
  const base = { fallbackTitle: null, images: [] };

  it("reads a retail page's sizes and guide, and never its text as measurements", () => {
    const reading = readListingPage({
      ...base,
      marketplace: "end",
      canonicalUrl: "https://www.endclothing.com/products/arc-light-shell-jacket",
      markdown: END_MARKDOWN,
      metadata: { ogTitle: "Arc Light Shell Jacket Black", title: "Arc Light Shell Jacket Black\n– END." },
      rawHtml: END_HTML,
    });
    expect(reading.extraction.measurements).toEqual({});
    expect(reading.extraction).toMatchObject({ category: "jacket", condition: "new", sizeLabel: null });
    expect(reading.facts).toMatchObject({ title: "Arc Light Shell Jacket Black", price: 2599, currency: "CAD", condition: "new" });
    // Smallest first, whatever order the shop listed its variants in.
    expect(reading.retail?.sizes.map((s) => s.label)).toEqual(["M", "L", "XL", "XXL"]);
    expect(reading.retail?.guide).toHaveLength(6);
    expect(reading.photos).toEqual(["https://www.endclothing.com/cdn/shop/files/abc123.jpg?v=1&width=1920"]);
  });

  it("falls back to the size picker when the product has no variants (SSENSE)", () => {
    const reading = readListingPage({
      ...base,
      marketplace: "ssense",
      canonicalUrl: "https://www.ssense.com/en-ca/men/product/example-brand/black-nylon-jacket/12345678",
      markdown: "Model is 6ft 2\" and wears size M.",
      metadata: { ogTitle: "Example Brand - Black Nylon Jacket", ogImage: "https://img.ssensemedia.com/images/w_640/123_1/example.jpg" },
      rawHtml: SSENSE_HTML,
    });
    expect(reading.retail?.sizes).toHaveLength(5);
    expect(reading.retail?.guide).toBeNull();
    expect(reading.facts).toMatchObject({ price: 1350, currency: "CAD" });
    expect(reading.photos).toEqual(["https://img.ssensemedia.com/images/w_640/123_1/example.jpg"]);
  });

  it("reads resale pages as before, using JSON-LD only for a missing price", () => {
    const reading = readListingPage({
      ...base,
      marketplace: "grailed",
      canonicalUrl: "https://www.grailed.com/listings/123",
      markdown: 'Wool cardigan, size M. Pit to pit 22"',
      metadata: { ogTitle: "Wool cardigan | Grailed" },
      rawHtml: ld({ "@type": "Product", offers: { price: "185", priceCurrency: "USD" } }),
    });
    expect(reading.retail).toBeNull();
    expect(reading.extraction.measurements.chest).toMatchObject({ basis: "flat" });
    expect(reading.facts).toMatchObject({ title: "Wool cardigan", price: 185, currency: "USD" });
  });
});

describe("other shops", () => {
  const page = (rawHtml: string | null, extra: Partial<PageInput> = {}) =>
    readListingPage({
      marketplace: "other",
      canonicalUrl: "https://shop.example.com/products/x",
      fallbackTitle: null,
      markdown: "",
      metadata: {},
      images: [],
      rawHtml,
      ...extra,
    });

  const crumbs = (...names: string[]) =>
    ld({ "@type": "BreadcrumbList", itemListElement: names.map((name, i) => ({ "@type": "ListItem", position: i + 1, name })) });

  it("reads a shop's product with sizes like a retailer, with breadcrumbs for the type", () => {
    const html = `${ld({
      "@type": "ProductGroup",
      name: "The Everyday Layer",
      hasVariant: ["S", "M", "L"].map((size) => ({ name: `The Everyday Layer - ${size}`, offers: { price: "180", priceCurrency: "CAD", availability: "InStock" } })),
    })}${crumbs("Home", "Men", "Jackets & Coats")}`;
    const reading = page(html, { markdown: "Model is 185cm and wears a size M. Chest 52 cm" });
    expect(reading.retail?.sizes.map((s) => s.label)).toEqual(["S", "M", "L"]);
    expect(reading.extraction).toMatchObject({ category: "jacket", measurements: {} });
    expect(reading.signals).toEqual({ product: true, apparel: true });
    expect(pageVerdict(reading)).toBe("ok");
  });

  it("reads a used one-off like a resale listing, without the model's measurements", () => {
    const html = ld({ "@type": "Product", name: "Vintage wool cardigan", offers: { price: "65", priceCurrency: "USD", itemCondition: "https://schema.org/UsedCondition" } });
    const reading = page(html, { markdown: 'Our model is 6ft with a 100 cm chest.\nPit to pit 22"\nLength 68 cm' });
    expect(reading.retail).toBeNull();
    expect(reading.extraction.measurements.chest).toMatchObject({ basis: "flat", cm: 55.9 });
    expect(reading.extraction.measurements.length).toMatchObject({ cm: 68 });
    expect(reading.text.markdown).not.toContain("100 cm");
    expect(reading.facts).toMatchObject({ title: "Vintage wool cardigan", price: 65, currency: "USD", condition: "good" });
    expect(pageVerdict(reading)).toBe("ok");
  });

  it("turns away pages that aren't a product", () => {
    const reading = page(ld({ "@type": "WebPage", name: "Our story" }), { metadata: { ogTitle: "Our story", "og:type": "website" } });
    expect(reading.signals?.product).toBe(false);
    expect(pageVerdict(reading)).toBe("not_product");
  });

  it("counts product meta tags as a product page", () => {
    const reading = page(null, { metadata: { ogTitle: "Linen shirt", "og:type": "product", "product:price:amount": "90", "product:price:currency": "CAD" } });
    expect(reading.signals?.product).toBe(true);
    expect(pageVerdict(reading)).toBe("ok");
  });

  it("turns away products that aren't clothing, or are clothing FitDNA doesn't cover", () => {
    const mug = page(`${ld({ "@type": "Product", name: "Stoneware mug", category: "Kitchen > Drinkware", offers: { price: "24", priceCurrency: "CAD" } })}`);
    expect(mug.signals).toEqual({ product: true, apparel: false });
    expect(pageVerdict(mug)).toBe("not_clothing");
    const jeans = page(ld({ "@type": "Product", name: "Slim selvedge jeans", offers: { price: "180", priceCurrency: "CAD" } }));
    expect(pageVerdict(jeans)).toBe("not_clothing");
  });

  it("keeps clothing whose type isn't clear, and lets the AI's reading settle it", () => {
    const unclear = page(ld({ "@type": "Product", name: "The Everyday Layer", offers: { price: "180", priceCurrency: "CAD" } }));
    expect(pageVerdict(unclear)).toBe("not_clothing");
    expect(pageVerdict(unclear, "knit")).toBe("ok");
    expect(pageVerdict(unclear, "out_of_scope")).toBe("not_clothing");
    const sized = page(`${ld({ "@type": "Product", name: "The Everyday Layer" })}<select name="options[Size]"><option>M</option><option>L</option></select>`);
    expect(sized.signals?.apparel).toBe(true);
    expect(pageVerdict(sized)).toBe("ok");
  });

  it("always keeps known marketplaces' pages", () => {
    const reading = readListingPage({ ...base(), marketplace: "grailed", markdown: "", metadata: { ogTitle: "Something" }, rawHtml: null });
    expect(reading.signals).toBeNull();
    expect(pageVerdict(reading)).toBe("ok");
  });
});

function base() {
  return { canonicalUrl: "https://www.grailed.com/listings/1", fallbackTitle: null, images: [] };
}

describe("stripShopNoise", () => {
  it("removes sentences about the model and body size guides, and keeps garment numbers", () => {
    const text = `Pit to pit 56 cm. The model is 6'1" and wears a size M. Length 70 cm
${END_MARKDOWN.split("## Example Brand size guide")[1]}
| Size | Pit to pit cm |
| --- | --- |
| M | 56 |
| L | 59 |`;
    const cleaned = stripShopNoise(text);
    expect(cleaned).toContain("Pit to pit 56 cm.");
    expect(cleaned).toContain("Length 70 cm");
    expect(cleaned).not.toMatch(/model/i);
    expect(cleaned).not.toContain("Chest CM");
    expect(cleaned).toContain("| M | 56 |");
  });
});

describe("readSizeOptions on other shops", () => {
  it("reads a picker named for size, with sold-out options", () => {
    const html = '<select name="options[Size]" id="SingleOptionSelector-0"><option value="S">S</option><option value="M">Medium</option><option value="L" disabled>L - Sold out</option></select>';
    expect(readSizeOptions(html)).toEqual([
      { label: "S", inStock: true },
      { label: "M", inStock: true },
      { label: "L", inStock: false },
    ]);
  });
});

describe("stripShopName", () => {
  it.each([
    ["Men's Better Sweater® Fleece Jacket | Patagonia | Sporting Life Online", ["sportinglife", "Sporting Life"], "Men's Better Sweater® Fleece Jacket | Patagonia"],
    ["Frank And Oak Flex Bomber Jacket - Men's | Altitude Sports", ["altitude-sports", null], "Frank And Oak Flex Bomber Jacket - Men's"],
    ["Linen Shirt – Example Brand", ["examplebrand", null], "Linen Shirt"],
    ["Arc Shell Jacket - M", ["arcshop", null], "Arc Shell Jacket - M"],
    ["Patagonia Better Sweater", ["patagonia", null], "Patagonia Better Sweater"],
  ])("%s", (title, names, expected) => expect(stripShopName(title, names)).toBe(expected));

  it("is applied to other shops' titles, using the address and og:site_name", () => {
    const reading = readListingPage({
      marketplace: "other",
      canonicalUrl: "https://www.sportinglife.ca/en-CA/mens-fleece/25245754.html",
      fallbackTitle: null,
      markdown: "",
      metadata: { ogTitle: "Men's Fleece Jacket | Patagonia | Sporting Life Online", "og:type": "product" },
      images: [],
      rawHtml: null,
    });
    expect(reading.facts.title).toBe("Men's Fleece Jacket | Patagonia");
  });
});

describe("product signals from microdata", () => {
  it("count schema.org microdata as product data", () => {
    const reading = readListingPage({
      marketplace: "other",
      canonicalUrl: "https://shop.example.com/item/1",
      fallbackTitle: null,
      markdown: "",
      metadata: { ogTitle: "Wool overshirt", "og:type": "website" },
      images: [],
      rawHtml: '<div itemscope itemtype="https://schema.org/Product"><span itemprop="price" content="120">$120</span></div>',
    });
    expect(reading.signals?.product).toBe(true);
    expect(pageVerdict(reading)).toBe("ok");
  });
});
