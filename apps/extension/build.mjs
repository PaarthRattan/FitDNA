// Builds the extension into dist/. FITDNA_URL is the FitDNA site it talks to: the only
// site it has standing permission for. Defaults to a local `npm run dev`.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const site = new URL(process.env.FITDNA_URL?.trim() || "http://localhost:3000");
const local = site.hostname === "localhost" || site.hostname === "127.0.0.1";
if (site.protocol !== "https:" && !(local && site.protocol === "http:")) {
  throw new Error("FITDNA_URL must be https, except on localhost.");
}

const { version } = JSON.parse(readFileSync(here("package.json"), "utf8"));
const manifest = {
  manifest_version: 3,
  name: "FitDNA",
  version,
  description: "See how a second-hand top or jacket should fit you, on the listing itself.",
  minimum_chrome_version: "116",
  action: { default_popup: "popup.html", default_title: "Check the fit" },
  icons: { 16: "icons/16.png", 48: "icons/48.png", 128: "icons/128.png" },
  // activeTab: the page you're on, only when you click the button. No access to other tabs or sites.
  permissions: ["activeTab", "scripting"],
  host_permissions: [`${site.protocol}//${site.hostname}/*`],
};

const dist = here("dist");
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
writeFileSync(`${dist}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
cpSync(here("src/popup.html"), `${dist}/popup.html`);
cpSync(here("src/popup.css"), `${dist}/popup.css`);
cpSync(here("icons"), `${dist}/icons`, { recursive: true });
await build({
  entryPoints: [here("src/popup.ts")],
  outfile: `${dist}/popup.js`,
  bundle: true,
  format: "iife",
  target: "chrome116",
  tsconfig: here("tsconfig.json"),
  define: { FITDNA_ORIGIN: JSON.stringify(site.origin) },
});
console.log(`Built dist/ for ${site.origin}`);
