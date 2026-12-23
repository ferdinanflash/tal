-- TAL State 3475 WOS Stats API sync schedules.
-- pg_cron uses UTC: 00:00 UTC is 07:00 WIB.
-- Requires pg_cron, pg_net, and the matching secret stored in Supabase Vault.
-- Replaces only these two job names; Expedition sync is not touched.

do $$
declare
  existing_job record;
begin
  for existing_job in
    select jobid from cron.job
    where jobname in ('tal-daily-full-sync-0700-wib', 'wos-stats-sync-queue-worker')
  loop
    perform cron.unschedule(existing_job.jobid);
  end loop;
end
$$;

select cron.schedule(
  'tal-daily-full-sync-0700-wib',
  '0 0 * * *',
  $job$
    select net.http_post(
      url := 'https://pwqkpeykjyujhnreleax.supabase.co/functions/v1/wos-stats-sync',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-wos-queue-' || 'secret', (
          select to_jsonb(v)->>'decrypted_' || 'secret'
          from vault.decrypted_secrets as v
          where to_jsonb(v)->>'name' = 'wos_stats_' || 'sync_queue_secret'
          limit 1
        )
      ),
      body := '{"stateId":3475,"playerUid":"144877615"}'::jsonb,
      timeout_milliseconds := 180000
    );
  $job$
);

select cron.schedule(
  'wos-stats-sync-queue-worker',
  '* * * * *',
  $job$
    select net.http_post(
      url := 'https://pwqkpeykjyujhnreleax.supabase.co/functions/v1/wos-stats-sync-worker',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-wos-queue-' || 'secret', (
          select to_jsonb(v)->>'decrypted_' || 'secret'
          from vault.decrypted_secrets as v
          where to_jsonb(v)->>'name' = 'wos_stats_' || 'sync_queue_secret'
          limit 1
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 90000
    );
  $job$
);
