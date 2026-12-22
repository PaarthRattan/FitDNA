import { PAGE_DATA_MAX, PAGE_META_KEYS, PAGE_TEXT_MAX, type ExtensionError, type ExtensionFit } from "@/lib/extension/types";
import { marketplaceLabel, parseListingUrl } from "@/lib/listings/url";
import { readPage } from "./read-page";
import { NOT_A_LISTING, errorView, render, type View } from "./view";

/** The FitDNA site this build talks to. Set by build.mjs. */
declare const FITDNA_ORIGIN: string;

const REQUEST_TIMEOUT_MS = 20_000;
const ERRORS: readonly ExtensionError[] = ["signed_out", "not_a_listing", "bad_request", "too_large", "forbidden", "failed"];

async function check(): Promise<View> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const parsed = parseListingUrl(tab?.url ?? "");
  // Off a listing, the page isn't read at all.
  if (tab?.id === undefined || !parsed.ok) return NOT_A_LISTING;
  document.getElementById("site")!.textContent = marketplaceLabel(parsed.marketplace, parsed.site);

  const fail = (error: ExtensionError) => errorView(error, parsed.canonicalUrl);
  const shopOnly = parsed.marketplace === "other";
  const [reading] = await chrome.scripting
    .executeScript({ target: { tabId: tab.id }, func: readPage, args: [[...PAGE_META_KEYS], PAGE_TEXT_MAX, PAGE_DATA_MAX, shopOnly] })
    .catch(() => []);
  if (!reading) return fail("bad_request");
  if (!reading.result) return shopOnly ? NOT_A_LISTING : fail("bad_request");

  let response: Response;
  try {
    response = await fetch(`${FITDNA_ORIGIN}/api/extension/fit`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reading.result),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    return fail("failed");
  }
  const body = (await response.json().catch(() => null)) as ExtensionFit | { error?: string } | null;
  if (response.ok && body && "action" in body) return { kind: "fit", fit: body };
  const error = body && "error" in body ? ERRORS.find((e) => e === body.error) : undefined;
  return fail(error ?? "failed");
}

function open(path: string) {
  void chrome.tabs.create({ url: `${FITDNA_ORIGIN}${path}` });
  window.close();
}

const root = document.getElementById("content")!;
check()
  .catch((error): View => {
    console.error(error);
    return errorView("failed", "");
  })
  .then((view) => render(root, view, open));
