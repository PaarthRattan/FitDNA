-- Product links from any shop, not only the eight known sites.
--
-- A link to another shop is stored as marketplace 'other' with its site name (the host,
-- e.g. 'uniqlo.com') for display. Whether the page is a product, and the product
-- clothing, is decided after it's read (src/lib/listings/page.ts); if not, the import
-- fails with one of the two new codes and the bare link is purged the next night.

alter table public.listings drop constraint listings_marketplace_check;
alter table public.listings add constraint listings_marketplace_check
  check (marketplace in ('ebay', 'grailed', 'poshmark', 'mercari', 'depop', 'vinted', 'ssense', 'end', 'other'));

alter table public.listings
  add column site text check (site ~ '^[a-z0-9.-]{3,253}$'),
  add constraint listings_other_site_check check (marketplace <> 'other' or site is not null);

-- Purchase snapshots name the site too, and must accept the new marketplaces (SSENSE
-- and END. were missing here in the previous migration).
alter table public.purchases drop constraint purchases_marketplace_check;
alter table public.purchases add constraint purchases_marketplace_check
  check (marketplace in ('ebay', 'grailed', 'poshmark', 'mercari', 'depop', 'vinted', 'ssense', 'end', 'other'));
alter table public.purchases add column site text check (site ~ '^[a-z0-9.-]{3,253}$');

alter table public.listing_imports drop constraint listing_imports_error_code_check;
alter table public.listing_imports add constraint listing_imports_error_code_check
  check (error_code in ('disabled', 'blocked', 'not_found', 'timeout', 'busy', 'failed', 'not_product', 'not_clothing'));
