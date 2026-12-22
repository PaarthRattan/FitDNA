import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { FooterNav, TopBanner } from "@/components/chrome";
import { Card, CardSub, CardTitle, CardTitleBar, Eyebrow } from "@/components/ui";
import { requireUser } from "@/lib/db/auth";
import { loadImport } from "@/lib/db/listings";
import { IMPORT_DAILY_CAP } from "@/lib/listings/constants";
import { IMPORT_MESSAGES, REJECTED_IMPORTS, type ImportError } from "@/lib/listings/status";
import { ImportForm } from "./import-form";
import { ImportProgress } from "./import-progress";

export const metadata: Metadata = { title: "Import a listing" };

/**
 * Seconds. Also the limit for this page's Server Actions, so the import started by
 * `startImport` (which runs after its response, via `after`) has time to finish.
 * Must be a literal for Next to read it.
 */
export const maxDuration = 60;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function NewListingPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const importId = first(params.import);
  const rejected = REJECTED_IMPORTS.find((r) => r === first(params.rejected));
  // From a saved search or the browser extension: filled in, but the user still presses the button.
  const startUrl = first(params.url)?.slice(0, 2000);
  const query = importId ? `?import=${encodeURIComponent(importId)}` : startUrl ? `?url=${encodeURIComponent(startUrl)}` : "";
  await requireUser(`/listings/new${query}`);

  if (importId) {
    const job = await loadImport(importId);
    if (!job) notFound();
    // A shop's product has no seller measurements to confirm: straight to its fit map.
    if (job.state === "done") redirect(job.retail ? `/search/${job.listingId}` : `/listings/${job.listingId}/edit?fetch=done`);
    // Not a product, or not clothing: nothing to fill in by hand, so back to the link form.
    if (job.state === "failed" && REJECTED_IMPORTS.includes(job.error)) redirect(`/listings/new?rejected=${job.error}`);
    if (job.state === "failed") redirect(`/listings/${job.listingId}/edit?fetch=${job.error}`);
    return (
      <Shell>
        <ImportProgress listingId={job.listingId} />
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="flex flex-col gap-4">
        {rejected && <Rejected why={rejected} />}
        <p>
          Paste the link to a top or jacket you&apos;re thinking of buying, from any shop or resale site. FitDNA reads the
          seller&apos;s measurements, you check them, and you see how it should fit you. For shops that sell it in several
          sizes, it finds your likely size and whether it&apos;s in stock.
        </p>
        <ImportForm defaultUrl={startUrl} />
        <p className="text-xs text-[#333] leading-[1.4]">
          We fetch the page with Firecrawl, our page-reading service, and keep the listing&apos;s details, not the page
          itself. If our own rules can&apos;t find every measurement, the listing&apos;s text (with names and contact
          details removed) is also read by DeepSeek&apos;s AI model. Neither ever receives anything about you. Up to{" "}
          {IMPORT_DAILY_CAP} links a day.
        </p>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <TopBanner title="Search all markets" />
      <Eyebrow tint="periwinkle">Import a listing</Eyebrow>
      <main className="p-5 flex-1">
        <Card className="max-w-2xl">
          <CardTitleBar>
            <CardTitle>PASTE A LINK</CardTitle>
            <CardSub>From any shop or resale site</CardSub>
          </CardTitleBar>
          <div className="p-4 font-body text-sm leading-[1.45]">{children}</div>
        </Card>
      </main>
      <FooterNav />
    </>
  );
}

function Rejected({ why }: { why: ImportError }) {
  return (
    <p role="alert" className="border border-ink bg-tint-salmon px-3 py-2 font-body text-sm">
      {IMPORT_MESSAGES[why]}
    </p>
  );
}
