/**
 * Runs inside the listing page, once, when the user clicks the button. Chrome copies
 * this one function into the page, so it can't use anything defined outside itself.
 *
 * Returns the page's visible text without menus, footers and links. Links are left out
 * because "similar items" cards are links, and their sizes aren't this listing's.
 */
export function readPage(metaKeys: readonly string[], maxText: number) {
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "NAV", "FOOTER", "A", "IFRAME", "SELECT", "TEXTAREA", "INPUT"]);
  const parts: string[] = [];
  let size = 0;

  const walk = (node: Node) => {
    if (size > maxText) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? "").replace(/\s+/g, " ");
      if (text === "") return;
      parts.push(text);
      size += text.length;
      return;
    }
    if (!(node instanceof Element) || SKIP.has(node.tagName.toUpperCase())) return;
    if (node.tagName === "BR") {
      parts.push("\n");
      return;
    }
    const display = getComputedStyle(node).display;
    if (display === "none") return;
    const cell = display === "table-cell";
    const block = !cell && !display.startsWith("inline") && display !== "contents";
    // Inline-blocks and flex or grid children sit apart on screen, so they don't run together here.
    const apart = cell || display.startsWith("inline-");
    if (block) parts.push("\n");
    else if (apart) parts.push(" ");
    for (const child of node.childNodes) walk(child);
    if (block) parts.push("\n");
    else if (apart) parts.push(" ");
  };
  walk(document.querySelector("main") ?? document.body);

  const meta: Record<string, string> = {};
  for (const tag of document.querySelectorAll("meta")) {
    const key = tag.getAttribute("property") ?? tag.getAttribute("name");
    if (key && metaKeys.includes(key) && !(key in meta)) meta[key] = tag.content;
  }

  return {
    url: location.href,
    title: document.title,
    meta,
    text: parts
      .join("")
      .replace(/ {2,}/g, " ")
      .replace(/ ?\n[ \n]*/g, "\n")
      .trim()
      .slice(0, maxText),
  };
}
