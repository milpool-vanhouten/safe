-- Run after schema.sql with Supabase Cron enabled. Reusing the job name updates it.
select cron.schedule(
  'safe-expire-report-contacts', '7 * * * *',
  $job$select public.safe_expire_reports();$job$
);
