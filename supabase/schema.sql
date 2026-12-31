-- Leads and funnel events for the personal data check.
--
-- Everything is prefixed safe_ because this shares a database with another
-- project.
--
-- The tables are locked down: nothing can read or write them directly through
-- the API. The site's server calls the safe-store function
-- (supabase/functions/safe-store). Rerun this file to upgrade an existing DB.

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

alter table public.safe_events add column if not exists campaign text;
alter table public.safe_events add column if not exists creative text;

-- Never transfer previous alert requests to the product waitlist.
create table if not exists public.safe_waitlist (
  email text primary key,
  interest text not null,
  source text,
  campaign text,
  creative text,
  consent_text text not null,
  confirmed boolean not null default false,
  created_at timestamptz not null default now()
);
-- Optional answers are erased along with the signup. Keep them out of event logs.
alter table public.safe_waitlist add column if not exists feedback text check (char_length(feedback) <= 300);
-- Null denotes the original invitation. A skipped review question is 'unspecified'.
alter table public.safe_waitlist add column if not exists review_style text
  check (review_style in ('plan','together','assisted','unspecified'));
alter table public.safe_events add column if not exists review_style text
  check (review_style in ('plan','together','assisted','unspecified'));
alter table public.safe_waitlist
  drop constraint if exists safe_waitlist_interest_check,
  add constraint safe_waitlist_interest_check check (interest in ('recovery', 'removal', 'monitoring', 'other', 'both', 'unspecified'));
alter table public.safe_waitlist enable row level security;
alter table public.safe_leads enable row level security;
alter table public.safe_events enable row level security;

alter table public.safe_events add column if not exists ad_id text;
alter table public.safe_events add column if not exists adset_id text;
alter table public.safe_events add column if not exists campaign_id text;
alter table public.safe_events add column if not exists publisher text;
alter table public.safe_events add column if not exists placement text;
alter table public.safe_waitlist add column if not exists ad_id text;
alter table public.safe_waitlist add column if not exists adset_id text;
alter table public.safe_waitlist add column if not exists campaign_id text;
alter table public.safe_waitlist add column if not exists publisher text;
alter table public.safe_waitlist add column if not exists placement text;

-- Private report records expire independently of the consented Plus list.
create table if not exists public.safe_report_contacts (
  id bigint generated always as identity primary key,
  email text not null check (char_length(email) between 3 and 254),
  score smallint not null check (score between 0 and 100),
  source text, campaign text, creative text,
  ad_id text, adset_id text, campaign_id text, publisher text, placement text,
  terms_version text not null check (terms_version = 'report-v1'),
  created_at timestamptz not null default now()
);
alter table public.safe_report_contacts enable row level security;
revoke all on public.safe_report_contacts from public, anon;
create index if not exists safe_contacts_time on public.safe_report_contacts (created_at);
create index if not exists safe_contacts_email on public.safe_report_contacts (email);
create index if not exists safe_events_time on public.safe_events (created_at);

-- Only the trusted write functions call this helper. Never include contact
-- information, report details, free text or a raw URL in the event history.
create or replace function public.safe_add_event(p jsonb, step text, choice text)
returns void language sql security definer set search_path = '' as $$
  insert into public.safe_events (type, source, detail, campaign, creative,
                                  ad_id, adset_id, campaign_id, publisher, placement, review_style)
  values (step, p->>'source', choice, p->>'campaign', p->>'creative',
          p->>'ad_id', p->>'adset_id', p->>'campaign_id', p->>'publisher', p->>'placement',
          case when step = 'signup' then p->>'review_style' end);
$$;
revoke all on function public.safe_add_event(jsonb,text,text) from public, anon;

create or replace function public.safe_save_report(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p->'entry'->>'terms_version' = 'report-v1' then
    insert into public.safe_report_contacts
      (email, score, source, campaign, creative, ad_id, adset_id, campaign_id, publisher, placement, terms_version)
    values (lower(trim(p->'entry'->>'email')), (p->'entry'->>'score')::smallint,
            p->>'source', p->>'campaign', p->>'creative', p->>'ad_id', p->>'adset_id',
            p->>'campaign_id', p->>'publisher', p->>'placement', 'report-v1');
  end if;
  perform public.safe_add_event(p, 'scan', null);
end;
$$;
revoke all on function public.safe_save_report(jsonb) from public, anon;

create or replace function public.safe_join_waitlist(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.safe_waitlist (email, interest, source, campaign, creative, consent_text, feedback,
                                    ad_id, adset_id, campaign_id, publisher, placement, review_style)
  values (lower(trim(p->>'email')), p->>'interest', left(p->>'source', 60),
          left(p->>'campaign', 60), left(p->>'creative', 60), left(p->>'consent_text', 120),
          nullif(trim(p->>'feedback'), ''), p->>'ad_id', p->>'adset_id',
          p->>'campaign_id', p->>'publisher', p->>'placement', p->>'review_style')
  on conflict (email) do nothing;
  -- Only a successful insertion earns credit. Erasing the signup later
  -- does not change the historical spend denominator.
  if found then
    perform public.safe_add_event(p, 'signup', p->>'interest');
  end if;
end;
$$;
revoke all on function public.safe_join_waitlist(jsonb) from public, anon;

create or replace function public.safe_track(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p->>'type' in ('view','scan_start','scan_error','report_view','survey_view','password_check') then
    perform public.safe_add_event(p, p->>'type', null);
  elsif (p->>'type' = 'survey_answer' and p->>'detail' in ('recovery','removal','monitoring','other'))
     or (p->>'type' = 'offer_click' and p->>'detail' in ('primary','followup','recovery','removal','both')) then
    perform public.safe_add_event(p, p->>'type', p->>'detail');
  end if;
end;
$$;
revoke all on function public.safe_track(jsonb) from public, anon;

create or replace function public.safe_expire_reports()
returns void language sql security definer set search_path = '' as $$
  delete from public.safe_report_contacts where created_at <= now() - interval '720 hours';
$$;
revoke all on function public.safe_expire_reports() from public, anon;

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

create or replace function public.safe_log_step(p_type text, p_source text, p_detail text, p_campaign text, p_creative text)
returns void language sql security definer set search_path = '' as $$
  insert into public.safe_events (type, source, detail, campaign, creative)
  select p_type, left(p_source, 60),
         case when p_type in ('survey_answer','offer_click') then p_detail end,
         left(p_campaign, 60), left(p_creative, 60)
  where p_type in ('view', 'scan', 'survey_view', 'password_check')
     or (p_type = 'survey_answer' and p_detail in ('recovery', 'removal', 'monitoring', 'other'))
     or (p_type = 'offer_click' and p_detail in ('primary', 'followup', 'recovery', 'removal', 'both'));
$$;

create or replace function public.safe_forget_lead(p_email text)
returns void language sql security definer set search_path = '' as $$
  delete from public.safe_report_contacts where email = lower(p_email);
  delete from public.safe_leads where email = lower(p_email);
  delete from public.safe_waitlist where email = lower(p_email);
$$;

revoke all on function public.safe_capture_lead(jsonb) from public;
revoke all on function public.safe_log_step(text, text, text, text, text) from public, anon;
revoke all on function public.safe_forget_lead(text) from public;
revoke all on function public.safe_capture_lead(jsonb) from anon;
revoke all on function public.safe_forget_lead(text) from anon;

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

-- Count unique, currently retained waitlist addresses, never client-side submissions.
-- Existing consumers of safe_funnel keep their original per-source totals.
create or replace view public.safe_campaign_funnel with (security_invoker = true) as
select coalesce(source, 'direct') as source, campaign, creative,
       count(*) filter (where type = 'view') as page_views,
       count(*) filter (where type = 'scan') as checks_run,
       count(*) filter (where type = 'survey_view') as survey_views,
       count(*) filter (where type = 'survey_answer' and detail = 'recovery') as recovery_first,
       count(*) filter (where type = 'survey_answer' and detail = 'removal') as removal_first,
       count(*) filter (where type = 'offer_click') as offer_clicks,
       count(*) filter (where type = 'waitlist') as waitlist_signups,
       count(*) filter (where type = 'waitlist' and detail = 'recovery') as recovery_signups,
       count(*) filter (where type = 'waitlist' and detail = 'removal') as removal_signups,
       count(*) filter (where type = 'waitlist' and detail = 'both') as both_signups,
       count(*) filter (where type = 'waitlist' and detail = 'unspecified') as unspecified_signups,
       count(*) filter (where type = 'offer_click' and detail = 'primary') as primary_opens,
       count(*) filter (where type = 'offer_click' and detail = 'followup') as followup_opens,
       count(*) filter (where type = 'survey_answer' and detail = 'monitoring') as monitoring_first,
       count(*) filter (where type = 'waitlist' and detail = 'monitoring') as monitoring_signups,
       count(*) filter (where type = 'survey_answer' and detail = 'other') as other_first,
       count(*) filter (where type = 'waitlist' and detail = 'other') as other_signups
from (
  select type, source, campaign, creative, detail from public.safe_events where type <> 'signup'
  union all
  select 'waitlist', source, campaign, creative, interest from public.safe_waitlist
) steps
group by 1, 2, 3
order by 4 desc;


-- Run privately in the SQL editor, with the Meta account's IANA time zone.
-- One row per local calendar day and ad. Include unresolved IDs for QA.
-- PostgreSQL requires recreating the function to append an output column.
drop function if exists public.safe_meta_daily(text,date,date);
create function public.safe_meta_daily(tz text, first_day date, last_day date)
returns table (
  day date, ad_id text, views bigint, starts bigint, errors bigint, reports bigint,
  displayed bigint, primary_clicks bigint, followup_clicks bigint, opens bigint,
  signups bigint, recovery bigint, removal bigint, other bigint, monitoring bigint, review_counts jsonb
) language sql stable security invoker set search_path = '' as $$
  with events as (
    select (e.created_at at time zone tz)::date as local_day,
           coalesce(e.ad_id, 'unattributed') as ad_key, e.type, e.detail, e.review_style
    from public.safe_events e
    where e.source in ('meta','facebook','paid_social')
      and e.created_at >= (first_day::timestamp at time zone tz)
      and e.created_at < ((last_day+1)::timestamp at time zone tz)
  ), preferences as (
    select local_day, ad_key, detail || '/' || review_style as preference, count(*) as requests
    from events where type = 'signup' and review_style is not null
    group by 1,2,3
  ), reviews as (
    select local_day, ad_key, jsonb_object_agg(preference, requests) as counts
    from preferences group by 1,2
  )
  select local_day, ad_key,
    count(*) filter (where type = 'view'),
    count(*) filter (where type = 'scan_start'),
    count(*) filter (where type = 'scan_error'),
    count(*) filter (where type = 'scan'),
    count(*) filter (where type = 'report_view'),
    count(*) filter (where type = 'offer_click' and detail = 'primary'),
    count(*) filter (where type = 'offer_click' and detail = 'followup'),
    count(*) filter (where type = 'survey_view'),
    count(*) filter (where type = 'signup'),
    count(*) filter (where type = 'signup' and detail = 'recovery'),
    count(*) filter (where type = 'signup' and detail = 'removal'),
    count(*) filter (where type = 'signup' and detail in ('both','unspecified','other')),
    count(*) filter (where type = 'signup' and detail = 'monitoring'),
    coalesce(counts, '{}'::jsonb)
  from events left join reviews using (local_day, ad_key)
  group by local_day, ad_key, counts order by 1,2;
$$;
revoke all on function public.safe_meta_daily(text,date,date) from public, anon;

-- The original site granted direct access to this older event writer.
-- Keep it available to the old server during the rollout, never to API users.
do $$
begin
  if to_regprocedure('public.safe_log_event(text,text,text)') is not null then
    revoke all on function public.safe_log_event(text,text,text) from public, anon, authenticated;
  end if;
end;
$$;

revoke all on public.safe_leads, public.safe_events, public.safe_waitlist,
  public.safe_report_contacts, public.safe_funnel, public.safe_campaign_funnel
  from public, anon, authenticated;

-- Some Supabase projects grant new functions to API roles by default.
-- Restrict only this site's named routines and private tables on the shared DB.
do $$
declare r record;
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.safe_report_contacts from authenticated;
    for r in select oid::regprocedure as fn from pg_proc
             where pronamespace = 'public'::regnamespace and proname in
             ('safe_capture_lead','safe_join_waitlist','safe_add_event','safe_log_step',
              'safe_save_report','safe_track','safe_forget_lead','safe_expire_reports','safe_meta_daily')
    loop
      execute format('revoke all on function %s from authenticated',r.fn);
    end loop;
  end if;
end;
$$;
