# FitDNA browser extension

Click the FitDNA button on a resale listing or a shop's product page to see the predicted fit,
your likely size, confidence, Purchase Confidence Score and written explanation there.

It reads the page only on that click, sends its text and product data to `/api/extension/fit`, and stores
nothing. On sites FitDNA doesn't know it first checks that the page says it's a product, and
sends nothing if it doesn't. Listing links and the reading rules are shared with `apps/web/src`.

## Try it

```bash
cd apps/extension
npm install
npm run build        # talks to http://localhost:3000
FITDNA_URL=https://your-site.example npm run build   # talks to a deployed FitDNA
```

In Chrome, open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and
pick `apps/extension/dist`. Sign in to FitDNA in the same browser first.

`npm test` and `npm run typecheck` need `apps/web` next to it, but not its dependencies.

## Known limits

- eBay shows the seller's description in a frame from another site, which the extension
  can't read, so there it only sees the item details. Importing the link reads more.
- It uses FitDNA's sign-in cookies, so it can look signed out when the browser blocks
  third-party cookies.
