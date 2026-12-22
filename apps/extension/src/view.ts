import type { ExtensionError, ExtensionFit } from "@/lib/extension/types";

/**
 * Draws the panel. Listing titles are written by strangers, so everything goes in as
 * text, never as HTML.
 */

export type View =
  | { kind: "fit"; fit: ExtensionFit }
  | { kind: "message"; text: string; action?: { label: string; path: string } };

const SITES = "eBay, Grailed, Poshmark, Mercari, Depop or Vinted";

export const NOT_A_LISTING: View = {
  kind: "message",
  text: `Open a single listing on ${SITES}, then click the FitDNA button again.`,
};

/** `url` is the listing's address, so signing in leads back to it. */
export function errorView(error: ExtensionError, url: string): View {
  const importPath = `/listings/new?url=${encodeURIComponent(url)}`;
  switch (error) {
    case "signed_out":
      return {
        kind: "message",
        text: "Sign in to FitDNA to see how this fits you, then come back to this page. Already signed in? Your browser may be blocking third-party cookies.",
        action: { label: "Sign in", path: `/login?next=${encodeURIComponent(importPath)}` },
      };
    case "not_a_listing":
      return NOT_A_LISTING;
    case "too_large":
    case "bad_request":
      return { kind: "message", text: "Couldn't read this page. Import its link instead.", action: { label: "Import the link", path: importPath } };
    default:
      return { kind: "message", text: "FitDNA couldn't be reached. Try again in a moment." };
  }
}

function el(tag: string, options: { className?: string; text?: string } = {}, ...children: Node[]): HTMLElement {
  const node = document.createElement(tag);
  if (options.className) node.className = options.className;
  if (options.text !== undefined) node.textContent = options.text;
  node.append(...children);
  return node;
}

function actionButton(action: { label: string; path: string }, open: (path: string) => void): HTMLElement {
  const button = el("button", { text: action.label }) as HTMLButtonElement;
  button.type = "button";
  button.addEventListener("click", () => open(action.path));
  return el("div", { className: "actions" }, button);
}

export function render(root: HTMLElement, view: View, open: (path: string) => void): void {
  if (view.kind === "message") {
    root.replaceChildren(el("p", { className: "message", text: view.text }), ...(view.action ? [actionButton(view.action, open)] : []));
    return;
  }
  const { fit } = view;
  const nodes: Node[] = [];
  if (fit.title) nodes.push(el("p", { className: "title", text: fit.title }));
  const p = fit.prediction;
  if (p) {
    nodes.push(
      el(
        "div",
        { className: `verdict ${p.zone}` },
        el("div", { className: "zone", text: p.zoneLabel }),
        el("p", { text: p.verdict }),
        ...(p.basis ? [el("p", { text: p.basis })] : []),
        ...(fit.bestSize ? [el("p", {}, el("b", { text: `Best size for you: ${fit.bestSize}.` }))] : []),
      ),
      el(
        "div",
        { className: "numbers" },
        el("div", {}, el("b", { text: `${p.confidence}%` }), el("span", { text: "FIT CONFIDENCE" })),
        el("div", {}, el("b", { text: p.score === null ? "—" : `${p.score}/100` }), el("span", { text: "PURCHASE SCORE" })),
      ),
      el(
        "table",
        {},
        el(
          "tbody",
          {},
          ...p.parts.map((part) => {
            const heading = el("th", { text: part.label });
            heading.setAttribute("scope", "row");
            return el("tr", {}, heading, el("td", {}, el("b", { text: part.zoneLabel ?? "—" }), document.createElement("br"), document.createTextNode(part.note)));
          }),
        ),
      ),
    );
  } else {
    nodes.push(el("p", { className: "message", text: fit.gap ?? "No prediction for this listing." }));
  }
  if (fit.chips.length) nodes.push(el("div", { className: "chips" }, ...fit.chips.map((text) => el("span", { text }))));
  nodes.push(actionButton(fit.action, open));
  if (p) {
    nodes.push(
      el("p", {
        className: "small",
        text: fit.imported ? "Uses this listing as saved on FitDNA, with any corrections you made." : "Read from this page just now. Check the seller's measurements before you buy.",
      }),
    );
  }
  root.replaceChildren(...nodes);
}
