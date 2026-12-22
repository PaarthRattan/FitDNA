import type { Metadata } from "next";
import { FooterNav, TopBanner } from "@/components/chrome";
import { Button, Card, CardTitle, CardTitleBar, Eyebrow } from "@/components/ui";
import { SUPPORTED_SITES } from "@/lib/listings/url";

export const metadata: Metadata = { title: "Browser extension" };

const STEPS = [
  `Open a top or jacket on ${SUPPORTED_SITES}.`,
  "Click the FitDNA button in your toolbar.",
  "See how it should fit you, how sure we are and why, without leaving the page.",
];

export default function Page() {
  // The store listing, once there is one. Only an https link is shown.
  const storeUrl = process.env.NEXT_PUBLIC_EXTENSION_URL?.trim();
  const available = storeUrl?.startsWith("https://");
  return (
    <>
      <TopBanner title="Browser extension" />
      <Eyebrow tint="steel">Browser extension</Eyebrow>
      <main className="p-5 flex-1 flex flex-col gap-5">
        <Card className="max-w-xl">
          <CardTitleBar>
            <CardTitle>FIT CHECKS WHILE YOU SHOP</CardTitle>
          </CardTitleBar>
          <div className="p-4 font-body text-sm leading-[1.45] flex flex-col gap-3">
            <ol className="list-decimal pl-5 flex flex-col gap-1">
              {STEPS.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            {available ? (
              <a
                href={storeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="self-start border border-ink bg-ink text-canvas font-ui font-bold uppercase text-xs leading-none px-4 py-2 no-underline hover:bg-primary hover:text-canvas"
              >
                Add to Chrome ↗
              </a>
            ) : (
              <>
                <p>It isn&apos;t in the Chrome Web Store yet. Until it is, paste a listing&apos;s link here instead.</p>
                <div>
                  <Button href="/listings/new">Paste a link</Button>
                </div>
              </>
            )}
          </div>
        </Card>
        <Card className="max-w-xl">
          <CardTitleBar>
            <CardTitle>WHAT IT READS</CardTitle>
          </CardTitleBar>
          <p className="p-4 font-body text-sm leading-[1.45]">
            Only the listing you&apos;re on, and only when you click the button. Its text is sent to FitDNA to work out your fit,
            then discarded. It can&apos;t see your other tabs or your browsing history.
          </p>
        </Card>
      </main>
      <FooterNav />
    </>
  );
}
