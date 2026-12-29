-- Safe to run on an existing project: no user data is read or changed, and every
-- statement can be run twice.

-- 1. Explicit table privileges.
-- Since 30 Oct 2026 Supabase no longer grants API roles access to new public tables
-- automatically, so a fresh project fails with "permission denied" without these.
-- Signed-out visitors (anon) never need table access. RLS still decides which rows.
grant select, insert, update, delete on
  public.users, public.categories, public.income_categories,
  public.transactions, public.income, public.recurring_rules
  to authenticated, service_role;

revoke all on
  public.users, public.categories, public.income_categories,
  public.transactions, public.income, public.recurring_rules
  from anon;

-- 2. Usage counters behind the AI rate limits. Only the server can touch them.
create table if not exists public.api_usage (
  subject text not null,            -- user id, or 'global'
  bucket text not null,             -- e.g. 'chat:day'
  window_start timestamptz not null,
  used integer not null default 0,
  primary key (subject, bucket, window_start)
);
alter table public.api_usage enable row level security;
revoke all on public.api_usage from anon, authenticated;
grant select, insert, update, delete on public.api_usage to service_role;

-- Atomically takes p_cost units from the current window. Returns false, taking
-- nothing, when that would pass p_limit.
create or replace function public.consume_api_quota(
  p_subject text, p_bucket text, p_window_seconds integer, p_limit integer, p_cost integer
) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
begin
  if p_cost < 1 or p_cost > p_limit then return false; end if;
  delete from public.api_usage where window_start < now() - interval '3 days';
  insert into public.api_usage as u (subject, bucket, window_start, used)
    values (p_subject, p_bucket, v_window, p_cost)
    on conflict (subject, bucket, window_start)
    do update set used = u.used + p_cost where u.used + p_cost <= p_limit;
  return found;
end;
$$;
revoke all on function public.consume_api_quota(text, text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_api_quota(text, text, integer, integer, integer) to service_role;
