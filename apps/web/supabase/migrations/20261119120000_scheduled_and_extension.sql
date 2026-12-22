-- Scheduled saved searches, retail sizes and restocks, and the browser extension.
--
-- * SSENSE and END. join the marketplaces. They are retailers: one product, many sizes,
--   stock per size, and usually only a brand body size guide (never used as garment
--   measurements; see src/lib/listings/retail.ts).
-- * Saved searches run on a schedule on the server (src/lib/scheduler/). Jobs have no
--   user session, so the server writes their results with the secret key; they never
--   read body data. Columns only the scheduler may change are protected with column
--   grants on top of row-level security.
-- * The extension's page reads are kept per user, never in the shared listing rows, so
--   nobody can plant measurements that other users would see. Writing them needs the
--   separate `extension` consent.

-- ---------------------------------------------------------------------------
-- Consent scope for the extension
-- ---------------------------------------------------------------------------

alter table public.consents drop constraint consents_scope_check;
alter table public.consents add constraint consents_scope_check check (scope in ('data', 'scan', 'extension'));

-- ---------------------------------------------------------------------------
-- Listings: two retailers, sizes with stock, the brand's body size guide
-- ---------------------------------------------------------------------------

alter table public.listings drop constraint listings_marketplace_check;
alter table public.listings add constraint listings_marketplace_check
  check (marketplace in ('ebay', 'grailed', 'poshmark', 'mercari', 'depop', 'vinted', 'ssense', 'end'));

alter table public.listings
  -- Retail only: [{label, in_stock}], in the shop's order.
  add column sizes jsonb check (sizes is null or (jsonb_typeof(sizes) = 'array' and jsonb_array_length(sizes) <= 30)),
  add column sizes_checked_at timestamptz,
  -- The brand's body size guide: [{label, chest_min_cm, chest_max_cm}]. Body sizes, not garment ones.
  add column size_guide jsonb check (
    size_guide is null or (jsonb_typeof(size_guide) = 'array' and jsonb_array_length(size_guide) between 2 and 15)
  ),
  -- The scheduler's lease while it re-checks stock.
  add column restock_claimed_until timestamptz;

-- How a listing reached a user: a pasted link (the daily cap counts only these), a page
-- read by the extension, or a saved search.
alter table public.listing_imports
  add column origin text not null default 'paste' check (origin in ('paste', 'extension', 'search'));

create index listing_imports_user_origin_created_idx on public.listing_imports (user_id, origin, created_at desc);

-- ---------------------------------------------------------------------------
-- Saved listings: the size to watch for a restock. The user sets watch_size (worked out
-- from their size recommendation in their own request); only the scheduler records stock.
-- ---------------------------------------------------------------------------

alter table public.saved_listings
  add column watch_size text check (char_length(watch_size) between 1 and 40),
  add column watch_in_stock boolean;

create function public.reset_watch_state() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.watch_size is distinct from old.watch_size then
    new.watch_in_stock := null;
  end if;
  return new;
end;
$$;

create trigger saved_listings_reset_watch
  before update of watch_size on public.saved_listings
  for each row execute function public.reset_watch_state();

create policy "saved_listings: owner updates"
  on public.saved_listings for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke update on public.saved_listings from anon, authenticated;
grant update (watch_size) on public.saved_listings to authenticated;

-- ---------------------------------------------------------------------------
-- Pages read by the extension, per user
-- ---------------------------------------------------------------------------

create table public.listing_page_reads (
  user_id uuid not null references auth.users (id) on delete cascade,
  listing_id uuid not null references public.listings (id) on delete cascade,
  title text check (char_length(title) <= 200),
  price numeric(10, 2) check (price >= 0),
  currency text check (currency ~ '^[A-Z]{3}$'),
  size_label text check (char_length(size_label) <= 40),
  condition text check (condition in ('new', 'like_new', 'excellent', 'good', 'fair', 'poor')),
  image_urls text[] not null default '{}' check (cardinality(image_urls) <= 8),
  sizes jsonb check (sizes is null or (jsonb_typeof(sizes) = 'array' and jsonb_array_length(sizes) <= 30)),
  -- The regex reading of the page text, and the AI one when the regex missed.
  fields jsonb not null default '{}' check (jsonb_typeof(fields) = 'object'),
  ai_fields jsonb check (ai_fields is null or jsonb_typeof(ai_fields) = 'object'),
  extractor_version text not null check (char_length(extractor_version) <= 80),
  content_hash text not null check (char_length(content_hash) <= 100),
  read_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

create index listing_page_reads_user_read_idx on public.listing_page_reads (user_id, read_at desc);

alter table public.listing_page_reads enable row level security;

create policy "listing_page_reads: owner reads"
  on public.listing_page_reads for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "listing_page_reads: owner inserts with consent"
  on public.listing_page_reads for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.listings l where l.id = listing_id)
    and (select public.has_current_consent('extension'))
  );

create policy "listing_page_reads: owner updates with consent"
  on public.listing_page_reads for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.listings l where l.id = listing_id)
    and (select public.has_current_consent('extension'))
  );

create policy "listing_page_reads: owner deletes"
  on public.listing_page_reads for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Saved searches. The user owns the search itself; the run state is the scheduler's.
-- ---------------------------------------------------------------------------

create table public.saved_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  marketplace text not null check (marketplace in ('ebay', 'grailed', 'ssense', 'end')),
  -- Which of the marketplace's sites, e.g. ebay.ca. Validated against a list in code.
  domain text not null check (domain ~ '^[a-z0-9.-]{3,40}$'),
  query text not null check (char_length(btrim(query)) between 1 and 100),
  category text check (category in ('tee', 'shirt', 'knit', 'jacket')),
  size_labels text[] not null default '{}' check (cardinality(size_labels) <= 6),
  max_price numeric(10, 2) check (max_price > 0),
  interval_hours integer not null default 24 check (interval_hours in (12, 24, 48)),
  enabled boolean not null default true,
  -- Run state, written only by the scheduler.
  last_run_at timestamptz,
  last_status text check (last_status in ('ok', 'empty', 'blocked', 'unsupported', 'failed')),
  last_result_count integer check (last_result_count >= 0),
  fail_count integer not null default 0 check (fail_count >= 0),
  blocked_until timestamptz,
  claimed_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create index saved_searches_user_idx on public.saved_searches (user_id, created_at);
create index saved_searches_due_idx on public.saved_searches (last_run_at) where enabled;

create trigger saved_searches_updated_at
  before update on public.saved_searches
  for each row execute function public.set_updated_at();

-- At most 10 per user, enforced here so two requests at once can't get past it.
create function public.limit_saved_searches() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('saved_searches'), hashtext(new.user_id::text));
  if (select count(*) from public.saved_searches s where s.user_id = new.user_id) >= 10 then
    raise exception 'saved search limit reached' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger saved_searches_limit
  before insert on public.saved_searches
  for each row execute function public.limit_saved_searches();

-- Turning a search back on, or changing it, clears the scheduler's failure state.
create function public.reset_search_state() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.query, new.marketplace, new.domain, new.enabled) is distinct from (old.query, old.marketplace, old.domain, old.enabled)
     and new.enabled and current_user = 'authenticated' then
    new.fail_count := 0;
    new.blocked_until := null;
  end if;
  return new;
end;
$$;

create trigger saved_searches_reset_state
  before update on public.saved_searches
  for each row execute function public.reset_search_state();

alter table public.saved_searches enable row level security;

create policy "saved_searches: owner reads"
  on public.saved_searches for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "saved_searches: owner inserts"
  on public.saved_searches for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "saved_searches: owner updates"
  on public.saved_searches for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "saved_searches: owner deletes"
  on public.saved_searches for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke insert, update on public.saved_searches from anon, authenticated;
grant insert (user_id, marketplace, domain, query, category, size_labels, max_price, interval_hours, enabled)
  on public.saved_searches to authenticated;
grant update (marketplace, domain, query, category, size_labels, max_price, interval_hours, enabled)
  on public.saved_searches to authenticated;

-- ---------------------------------------------------------------------------
-- What each run found. Inserted by the scheduler; the user can only hide a result.
-- ---------------------------------------------------------------------------

create table public.search_results (
  id uuid primary key default gen_random_uuid(),
  saved_search_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  marketplace text not null check (marketplace in ('ebay', 'grailed', 'ssense', 'end')),
  canonical_url text not null check (canonical_url like 'https://%' and char_length(canonical_url) <= 500),
  title text check (char_length(title) <= 200),
  price numeric(10, 2) check (price >= 0),
  currency text check (currency ~ '^[A-Z]{3}$'),
  size_label text check (char_length(size_label) <= 40),
  -- Retail cards list the sizes in stock.
  sizes text[] not null default '{}' check (cardinality(sizes) <= 20),
  image_url text check (image_url like 'https://%' and char_length(image_url) <= 500),
  -- Set once the listing has been read in full (and imported for this user).
  listing_id uuid references public.listings (id) on delete set null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  hidden boolean not null default false,
  unique (saved_search_id, canonical_url),
  unique (id, user_id),
  foreign key (saved_search_id, user_id) references public.saved_searches (id, user_id) on delete cascade
);

create index search_results_user_seen_idx on public.search_results (user_id, first_seen_at desc);

alter table public.search_results enable row level security;

create policy "search_results: owner reads"
  on public.search_results for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "search_results: owner updates"
  on public.search_results for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "search_results: owner deletes"
  on public.search_results for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke update on public.search_results from anon, authenticated;
grant update (hidden) on public.search_results to authenticated;

-- ---------------------------------------------------------------------------
-- Notifications: new hits and restocks. Inserted by the scheduler.
-- ---------------------------------------------------------------------------

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('new_hit', 'restock')),
  search_result_id uuid,
  listing_id uuid references public.listings (id) on delete cascade,
  size_label text check (char_length(size_label) <= 40),
  created_at timestamptz not null default now(),
  seen_at timestamptz,
  foreign key (search_result_id, user_id) references public.search_results (id, user_id) on delete cascade,
  check ((kind = 'new_hit') = (search_result_id is not null)),
  check (kind <> 'restock' or (listing_id is not null and size_label is not null))
);

create index notifications_user_created_idx on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;

create policy "notifications: owner reads"
  on public.notifications for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "notifications: owner updates"
  on public.notifications for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "notifications: owner deletes"
  on public.notifications for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke update on public.notifications from anon, authenticated;
grant update (seen_at) on public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- Server-only: the Firecrawl credit ledger, and the extension's one-time connect codes.
-- Row-level security with no policies: no API role can read or write them.
-- ---------------------------------------------------------------------------

create table public.scrape_runs (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('import', 'search', 'listing', 'restock')),
  marketplace text not null check (char_length(marketplace) <= 20),
  status text not null check (status in ('ok', 'blocked', 'not_found', 'timeout', 'busy', 'failed', 'disabled')),
  credits integer not null default 0 check (credits between 0 and 100),
  ms integer check (ms >= 0),
  created_at timestamptz not null default now()
);

create index scrape_runs_created_idx on public.scrape_runs (created_at);

alter table public.scrape_runs enable row level security;

create table public.extension_connect_codes (
  -- SHA-256 of the code; the code itself is never stored.
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.extension_connect_codes enable row level security;

-- ---------------------------------------------------------------------------
-- Claiming due work. Each call leases what it returns, so overlapping scheduler runs
-- never take the same job; a lease that runs out (a crashed run) frees the job again.
-- Only the server role may call these.
-- ---------------------------------------------------------------------------

create function public.claim_due_searches(p_limit integer, p_lease_seconds integer)
returns setof public.saved_searches
language sql
set search_path = ''
as $$
  update public.saved_searches s
  set claimed_until = now() + make_interval(secs => p_lease_seconds)
  where s.id in (
    select d.id from public.saved_searches d
    where d.enabled
      and (d.blocked_until is null or d.blocked_until <= now())
      and (d.claimed_until is null or d.claimed_until <= now())
      and (d.last_run_at is null or d.last_run_at + make_interval(hours => d.interval_hours) <= now())
    order by d.last_run_at nulls first
    limit p_limit
    for update skip locked
  )
  returning s.*;
$$;

create function public.claim_due_restocks(p_limit integer, p_lease_seconds integer, p_every_hours integer)
returns table (id uuid, marketplace text, canonical_url text)
language sql
set search_path = ''
as $$
  update public.listings l
  set restock_claimed_until = now() + make_interval(secs => p_lease_seconds)
  where l.id in (
    select d.id from public.listings d
    where d.marketplace in ('ssense', 'end')
      and exists (select 1 from public.saved_listings w where w.listing_id = d.id and w.watch_size is not null)
      and (d.sizes_checked_at is null or d.sizes_checked_at + make_interval(hours => p_every_hours) <= now())
      and (d.restock_claimed_until is null or d.restock_claimed_until <= now())
    order by d.sizes_checked_at nulls first
    limit p_limit
    for update skip locked
  )
  returning l.id, l.marketplace, l.canonical_url;
$$;

revoke execute on function public.claim_due_searches(integer, integer) from public, anon, authenticated;
revoke execute on function public.claim_due_restocks(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_due_searches(integer, integer) to service_role;
grant execute on function public.claim_due_restocks(integer, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Retention, re-created with the new tables. The return type changes, so drop first.
-- ---------------------------------------------------------------------------

drop function public.purge_expired();

create function public.purge_expired()
returns table (
  listings_deleted integer,
  ai_runs_deleted integer,
  scans_deleted integer,
  page_reads_deleted integer,
  search_results_deleted integer,
  notifications_deleted integer,
  scrape_runs_deleted integer
)
language plpgsql
set search_path = ''
as $$
declare
  n_listings integer;
  n_runs integer;
  n_scans integer;
  n_reads integer;
  n_results integer;
  n_notes integer;
  n_scrapes integer;
begin
  delete from public.listings
  where not is_demo and coalesce(retention_until, created_at + interval '90 days') < now();
  get diagnostics n_listings = row_count;

  delete from public.ai_runs where created_at < now() - interval '90 days';
  get diagnostics n_runs = row_count;

  delete from public.scans where status <> 'done' and created_at < now() - interval '30 days';
  get diagnostics n_scans = row_count;

  delete from public.listing_page_reads where read_at < now() - interval '90 days';
  get diagnostics n_reads = row_count;

  delete from public.search_results where last_seen_at < now() - interval '30 days';
  get diagnostics n_results = row_count;

  delete from public.notifications where created_at < now() - interval '30 days';
  get diagnostics n_notes = row_count;

  delete from public.scrape_runs where created_at < now() - interval '90 days';
  get diagnostics n_scrapes = row_count;

  delete from public.extension_connect_codes where expires_at < now() - interval '1 day';

  return query select n_listings, n_runs, n_scans, n_reads, n_results, n_notes, n_scrapes;
end;
$$;

revoke execute on function public.purge_expired() from public, anon, authenticated;
