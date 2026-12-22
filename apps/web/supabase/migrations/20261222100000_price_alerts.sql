-- Price alerts: "tell me when this listing gets cheaper".
--
-- * price_alerts: owner-only, one per user and listing. Whether an alert has been hit is
--   worked out on read from the listing's current price; the server stores only that it
--   has told the user (notified_at), so each drop is announced once.
-- * A drop is a notification like a new hit or a restock (kind 'price_drop').
-- * claim_due_prices: hands the scheduler the watched listings whose price is due a check.
-- * listings.price_checked_at: when the server last tried to read this listing's price,
--   on import or by the scheduler, whether or not it worked.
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
  -- When the user was told the alert was hit; cleared when the price goes back up. Server-only.
  notified_at timestamptz,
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

revoke insert, update on public.price_alerts from anon, authenticated;
grant insert (user_id, listing_id, start_price, currency, target_price, started_at) on public.price_alerts to authenticated;
grant update (user_id, listing_id, start_price, currency, target_price, started_at) on public.price_alerts to authenticated;

-- Starting an alert again, or changing it, means the next drop is news again.
create function public.reset_price_alert() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.start_price, new.currency, new.target_price, new.started_at)
     is distinct from (old.start_price, old.currency, old.target_price, old.started_at) then
    new.notified_at := null;
  end if;
  return new;
end;
$$;

create trigger price_alerts_reset
  before update on public.price_alerts
  for each row execute function public.reset_price_alert();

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

-- ---------------------------------------------------------------------------
-- Price checks run in the scheduler, next to saved searches and restock checks.
-- ---------------------------------------------------------------------------

alter table public.scrape_runs
  drop constraint scrape_runs_kind_check,
  add constraint scrape_runs_kind_check check (kind in ('import', 'search', 'listing', 'restock', 'price'));

alter table public.notifications
  drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (kind in ('new_hit', 'restock', 'price_drop')),
  add constraint notifications_price_drop_check check (kind <> 'price_drop' or listing_id is not null);

-- Shares restock_claimed_until with claim_due_restocks: both jobs read the same page, so
-- a listing someone watches for both is read once (the restock check records the price too).
create function public.claim_due_prices(p_limit integer, p_lease_seconds integer, p_every_hours integer, p_alert_days integer)
returns table (id uuid, marketplace text, canonical_url text)
language sql
set search_path = ''
as $$
  update public.listings l
  set restock_claimed_until = now() + make_interval(secs => p_lease_seconds)
  where l.id in (
    select d.id from public.listings d
    where not d.is_demo
      and d.gone_at is null
      and exists (
        select 1 from public.price_alerts a
        where a.listing_id = d.id and a.started_at > now() - make_interval(days => p_alert_days)
      )
      and (d.price_checked_at is null or d.price_checked_at + make_interval(hours => p_every_hours) <= now())
      and (d.restock_claimed_until is null or d.restock_claimed_until <= now())
    order by d.price_checked_at nulls first
    limit p_limit
    for update skip locked
  )
  returning l.id, l.marketplace, l.canonical_url;
$$;

revoke execute on function public.claim_due_prices(integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_due_prices(integer, integer, integer, integer) to service_role;
