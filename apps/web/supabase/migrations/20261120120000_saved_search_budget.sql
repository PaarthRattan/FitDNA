-- Saved searches: SSENSE searches men's or women's, so a search can name a department.
-- The scheduler's monthly credit budget: a total of the ledger, for the server only.

alter table public.saved_searches
  add column department text check (department in ('men', 'women'));

grant insert (department) on public.saved_searches to authenticated;
grant update (department) on public.saved_searches to authenticated;

-- Credits recorded since a moment (the start of the month). PostgREST has no aggregates
-- here, so the sum is a function; only the server role may call it.
create function public.scrape_credits_since(p_since timestamptz)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(credits), 0)::integer from public.scrape_runs where created_at >= p_since;
$$;

revoke execute on function public.scrape_credits_since(timestamptz) from public, anon, authenticated;
grant execute on function public.scrape_credits_since(timestamptz) to service_role;
