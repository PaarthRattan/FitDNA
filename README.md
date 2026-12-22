# FitDNA

**Know your fit. Before you buy.**

FitDNA builds a *Fit Passport* from a guided phone body scan plus a few reference garments you already own, then predicts how tops and jackets across every marketplace will fit you — with a Purchase Confidence Score that blends fit, price history, condition and seller reliability.

## Repo layout

- `apps/web` — Next.js 16 app (App Router, Tailwind v4). Screens implemented from the design mockups:
  - `/` Wardrobe dashboard: reference garments, recent predictions, passport nudge
  - `/passport` Fit Passport: measurements, fit preferences, reference garment slots
  - `/listings/new` Paste a product link from any shop or resale site; resale listings' measurements are read and you confirm them, and shops that sell several sizes give your likely size and stock
  - `/recommended` What fits you: results from saved searches, items back in stock, and your listings that fit
  - `/searches` Saved searches on Grailed, eBay, SSENSE and END., checked on a schedule (development only until the terms review)
  - `/search` Your listings, ranked by Purchase Confidence Score, with a "fits me" filter
  - `/search/[id]` Fit map v1 for a listing (coloured zones from the fit engine, no cloth physics)
  - `/saved` Saved listings
  - `/alerts` Price alerts: watched listings, checked daily by the scheduler
- `apps/extension` — Chrome extension: the same fit prediction on the listing page itself
- `design/` — `ROADMAP.md` (plan, stack, legal gates), `DESIGN-dell-1996.md` (visual system spec), and `support.js` (generated design-canvas runtime; do not edit)

Visual language is the Dell '96 catalog system: black page frame, ribbon cards, eight-colour tint family used as fit-zone colours, Arial Black / Helvetica / Times stack, hard shadows only.

## Run

```bash
cd apps/web
npm install
npm run db:start             # optional: local Supabase in Docker (needs Docker Desktop running)
cp .env.example .env.local   # then fill in the values `npx supabase status` prints
npm run dev      # http://localhost:3000
npm test         # fit engine + database (RLS) tests
npm run build && npm run start
npm run lint
```

The fit engine, the Fit Passport (sign-in, consent, measurements, reference garments) and listing import are real. Reading listing pages needs a Firecrawl key (`FIRECRAWL_API_KEY`, `FIRECRAWL_ENABLED=true` in `.env.local`); without one, imported listings are filled in by hand. Measurements the rules can't read are read by DeepSeek when `DEEPSEEK_API_KEY` and `AI_ENABLED=true` are set; `npm run eval` scores that reading. Saved searches, restock checks and price alerts run from `/api/cron/scheduled` (hourly on Vercel, `vercel.json`) when `SCHEDULED_SCRAPING_ENABLED=true` and `CRON_SECRET` are set; see `.env.example`. Locally, `npm run db:reset` loads four demo listings. Without Supabase settings, signed-in pages redirect to `/login`.
