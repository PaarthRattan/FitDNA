-- Price alerts: "tell me when this listing gets cheaper".
--
-- * price_alerts: owner-only, one per user and listing. Whether an alert has been hit is
--   worked out on read from the listing's current price, never stored.
-- * listings.price_checked_at: when the server last tried to read this listing's price,
--   on import or in the daily check (src/lib/listings/price-check.ts), whether or not it worked.
-- * listings.gone_at: when the marketplace first said the listing no longer exists.
--   Gone listings aren't checked again; importing the link again clears it.
--
-- A successful price check moves the listing's retention date like any other fetch.
-- An alert is only checked for 90 days after it starts, so it can't keep a listing forever.

alter table public.listings
  add column price_checked_at timestamptz,
  add column gone_at timestamptz;

create table public.price_alerts (
  user_id uuid not null references auth.users (id) on delete cascade,
  listing_id uuid not null references public.listings (id) on delete cascade,
  -- The price when the user started watching; any drop below it counts when there's no target.
  start_price numeric(10, 2) not null check (start_price >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  target_price numeric(10, 2) check (target_price > 0),
  started_at timestamptz not null default now() check (started_at <= now() + interval '5 minutes'),
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

create index price_alerts_listing_idx on public.price_alerts (listing_id, started_at desc);

alter table public.price_alerts enable row level security;

create policy "price_alerts: owner reads"
  on public.price_alerts for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "price_alerts: owner inserts"
  on public.price_alerts for insert to authenticated
  with check ((select auth.uid()) = user_id and exists (select 1 from public.listings l where l.id = listing_id and not l.is_demo));

create policy "price_alerts: owner updates"
  on public.price_alerts for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and exists (select 1 from public.listings l where l.id = listing_id and not l.is_demo));

create policy "price_alerts: owner deletes"
  on public.price_alerts for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Each watched listing can cost a page read a day, so the number per user is capped
-- here rather than only in the app. Keep in step with PRICE_ALERT_CAP.
create function public.enforce_price_alert_cap() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- One insert per user at a time, so two at once can't both take the last place.
  perform pg_advisory_xact_lock(hashtextextended('price_alerts:' || new.user_id::text, 0));
  if (
    select count(*) from public.price_alerts a
    where a.user_id = new.user_id and a.listing_id <> new.listing_id
  ) >= 20 then
    raise exception 'price_alert_cap';
  end if;
  return new;
end;
$$;

create trigger price_alerts_cap
  before insert on public.price_alerts
  for each row execute function public.enforce_price_alert_cap();
