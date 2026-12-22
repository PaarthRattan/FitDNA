// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listingFromPage } from "@/lib/extension/page";
import { PAGE_DATA_MAX, PAGE_META_KEYS, PAGE_TEXT_MAX, type ExtensionFit } from "@/lib/extension/types";
import { readPage } from "../src/read-page";
import { errorView, render } from "../src/view";

const read = (max = PAGE_TEXT_MAX) => readPage(PAGE_META_KEYS, max, PAGE_DATA_MAX, false)!;

beforeEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

describe("readPage", () => {
  it("keeps the description's lines and table rows", () => {
    document.body.innerHTML = `<main><h1>Wool <b>cardigan</b></h1><p>Pit to pit: 22 in<br>Length: 27 in</p>
      <table><tr><td>Sleeve</td><td>25 in</td></tr></table></main>`;
    expect(read().text).toBe("Wool cardigan\nPit to pit: 22 in\nLength: 27 in\nSleeve 25 in");
  });

  it("leaves out menus, links, hidden text and scripts, so other items' numbers aren't read", () => {
    document.body.innerHTML = `<nav>Length 10 in</nav><div>Pit to pit: 22 in</div>
      <a href="/listings/2">Pit to pit: 30 in</a><div style="display:none">Chest 99 in</div>
      <script>var length = "50 in"</script><footer>Sleeve 1 in</footer>`;
    expect(read().text).toBe("Pit to pit: 22 in");
  });

  it("reads only the listed meta tags and stops at the text limit", () => {
    document.head.innerHTML = `<title>T</title><meta property="og:title" content="Cardigan"><meta name="csrf-token" content="secret">`;
    document.body.textContent = "word ".repeat(100);
    const page = read(50);
    expect(page.meta).toEqual({ "og:title": "Cardigan" });
    expect(page.text.length).toBeLessThanOrEqual(50);
  });

  it("on a site it doesn't know, returns nothing unless the page says it's a product", () => {
    const shop = () => readPage(PAGE_META_KEYS, PAGE_TEXT_MAX, PAGE_DATA_MAX, true);
    document.body.innerHTML = `<main>Private message: length 27 in</main><script type="application/ld+json">{"@type":"BreadcrumbList"}</script>`;
    expect(shop()).toBeNull();
    document.head.innerHTML = `<meta property="og:type" content="product">`;
    expect(shop()?.text).toContain("Private message");
  });

  it("sends the product data and size picker, and no other scripts or selects", () => {
    document.body.innerHTML = `<main><script>var secret = 1</script><script type="application/ld+json">{"@type":"Product","name":"Tee"}</script>
      <select name="country"><option>Canada</option></select><select><option>Select a size</option><option>M</option></select></main>`;
    const { data } = read();
    expect(data).toContain('"name":"Tee"');
    expect(data).toContain("Select a size");
    expect(data).not.toMatch(/secret|Canada/);
  });

  it("gives the server's reader what it needs", () => {
    document.head.innerHTML = `<title>Wool cardigan | Grailed</title>`;
    document.body.innerHTML = `<main><div>Size: M</div><ul><li>Pit to pit</li><li>22 in</li><li>Shoulder - 17.5 in</li></ul></main>`;
    const listing = listingFromPage({ ...read(), url: "https://www.grailed.com/listings/123456" })!;
    expect(listing.effective.category).toBe("knit");
    expect(listing.effective.sizeLabel).toBe("M");
    expect(listing.effective.measurements.chest?.cm).toBe(55.9);
    expect(listing.effective.measurements.shoulder?.cm).toBe(44.5);
  });
});

const FIT: ExtensionFit = {
  site: "Grailed",
  title: `<img src=x onerror="alert(1)">`,
  prediction: {
    zone: "ideal", zoneLabel: "IDEAL", verdict: "Should fit like your grey zip-up.", basis: "Based on the seller's measurements.",
    confidence: 81, score: 88, parts: [{ label: "Chest", zoneLabel: "IDEAL", note: "±0 cm vs. grey zip-up" }],
  },
  gap: null, bestSize: null, chips: ["SIZE M"], imported: false, action: { label: "Save to FitDNA", path: "/listings/new?url=x" },
};

describe("render", () => {
  it("shows the prediction, with the seller's title as text rather than HTML", () => {
    render(document.body, { kind: "fit", fit: FIT }, () => {});
    expect(document.querySelector("img")).toBeNull();
    expect(document.body.textContent).toContain(FIT.title);
    expect(document.body.textContent).toContain("81%");
    expect(document.body.textContent).toContain("88/100");
  });

  it("opens the action's path", () => {
    const open = vi.fn();
    render(document.body, { kind: "fit", fit: { ...FIT, prediction: null, gap: "No measurements yet." } }, open);
    expect(document.body.textContent).toContain("No measurements yet.");
    document.querySelector("button")!.click();
    expect(open).toHaveBeenCalledWith("/listings/new?url=x");
  });

  it("leads back to the listing after signing in", () => {
    const view = errorView("signed_out", "https://www.grailed.com/listings/1");
    expect(view).toMatchObject({ action: { path: "/login?next=%2Flistings%2Fnew%3Furl%3Dhttps%253A%252F%252Fwww.grailed.com%252Flistings%252F1" } });
  });
});
