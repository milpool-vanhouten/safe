-- Leads and funnel events for the personal data check.
--
-- Everything is prefixed safe_ because this shares a database with another
-- project.
--
-- Both tables are locked down: nothing can read or write them directly through
-- the API. The site's server calls the safe-store function
-- (supabase/functions/safe-store), which runs the three functions at the bottom.

create table if not exists public.safe_leads (
  email         text primary key,
  first_name    text,
  last_name     text,
  state         text,
  risk_score    integer,
  risk_label    text,
  breach_count  integer,
  source        text,
  consent_text  text,
  confirmed     boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.safe_events (
  id          bigint generated always as identity primary key,
  type        text not null,
  source      text,
  detail      text,
  created_at  timestamptz not null default now()
);

alter table public.safe_leads enable row level security;
alter table public.safe_events enable row level security;

-- One row per email. A repeat check updates the row.
create or replace function public.safe_capture_lead(p jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.safe_leads (email, first_name, last_name, state, risk_score, risk_label, breach_count, source, consent_text)
  values (
    left(lower(p->>'email'), 254), left(p->>'first_name', 40), left(p->>'last_name', 40), left(p->>'state', 2),
    (p->>'risk_score')::int, left(p->>'risk_label', 30), (p->>'breach_count')::int, left(p->>'source', 60), left(p->>'consent_text', 120)
  )
  on conflict (email) do update set
    first_name   = coalesce(excluded.first_name, public.safe_leads.first_name),
    last_name    = coalesce(excluded.last_name, public.safe_leads.last_name),
    state        = coalesce(excluded.state, public.safe_leads.state),
    risk_score   = excluded.risk_score,
    risk_label   = excluded.risk_label,
    breach_count = excluded.breach_count,
    updated_at   = now();
$$;

create or replace function public.safe_log_event(p_type text, p_source text, p_detail text)
returns void language sql security definer set search_path = '' as $$
  insert into public.safe_events (type, source, detail)
  select left(p_type, 30), left(p_source, 60), left(p_detail, 40)
  where p_type in ('view', 'scan', 'offer_click', 'password_check');
$$;

create or replace function public.safe_forget_lead(p_email text)
returns void language sql security definer set search_path = '' as $$
  delete from public.safe_leads where email = lower(p_email);
$$;

revoke all on function public.safe_capture_lead(jsonb) from public;
revoke all on function public.safe_log_event(text, text, text) from public;
revoke all on function public.safe_forget_lead(text) from public;
grant execute on function public.safe_capture_lead(jsonb) to anon;
grant execute on function public.safe_log_event(text, text, text) to anon;
grant execute on function public.safe_forget_lead(text) to anon;

-- The numbers to watch, by where the visitor came from.
create or replace view public.safe_funnel with (security_invoker = true) as
select
  coalesce(source, 'direct')                          as source,
  count(*) filter (where type = 'view')               as page_views,
  count(*) filter (where type = 'scan')               as checks_run,
  count(*) filter (where type = 'offer_click')        as offer_clicks,
  count(*) filter (where type = 'password_check')     as password_checks
from public.safe_events
group by 1
order by 2 desc;
