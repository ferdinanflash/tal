# Supabase WOS Stats Sync

This folder contains the deployable source for the TAL Whiteout Stats API sync pipeline.

## Components

| Component | Purpose |
|---|---|
| `functions/wos-stats-sync` | Refreshes State 3475 core resources and alliance rosters, protects existing TAL alliance assignments, detects valid Chief IDs, and queues stale/missing Heroes profiles. |
| `functions/wos-stats-sync-worker` | Processes up to 10 queued API resources per invocation, stores snapshots, and retries transient provider failures. |
| `migrations/20261223000000_wos_stats_sync_cron.sql` | Recreates the daily full-sync and minute queue-worker schedules. |

## Schedule (State 3475)

All schedules use UTC in pg_cron:

- `tal-daily-full-sync-0700-wib`: `0 0 * * *` UTC = **07:00 WIB daily**. Calls `wos-stats-sync` for state `3475`, player UID `144877615`.
- `wos-stats-sync-queue-worker`: `* * * * *` UTC = every minute. Calls `wos-stats-sync-worker` to drain queued resources in batches of 10.

The separate `wos-expedition-sync-worker` job belongs to the Expedition sync pipeline and is intentionally not modified by this migration.

## Live cron configuration

The production pg_cron jobs are managed in the Supabase project, not automatically applied by a GitHub Pages deploy. The active jobs are `tal-daily-full-sync-0700-wib` (`0 0 * * *` UTC) and `wos-stats-sync-queue-worker` (`* * * * *` UTC). The SQL command for each job calls the matching Edge Function and reads its queue secret from Supabase Vault at runtime. Do not create a second job with the same purpose; inspect `cron.job` first when changing schedules. The separate `wos-expedition-sync-worker` is outside this pipeline.

## Required secrets

Keep credentials outside Git:

- Supabase runtime provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
- Configure the provider API key expected by the Edge Function as a Supabase Function Secret.
- Supabase Vault must contain `wos_stats_sync_queue_secret`. Cron reads this secret at runtime to send the `x-wos-queue-secret` header.

Never commit provider API keys, privileged database keys, queue secrets, or decrypted Vault values.

## Deploy

From the repository root, with Supabase CLI linked to project `pwqkpeykjyujhnreleax`:

```sh
supabase functions deploy wos-stats-sync --no-verify-jwt
supabase functions deploy wos-stats-sync-worker --no-verify-jwt
```

The `verify_jwt = false` settings are intentional: the functions validate their dedicated queue-secret header and/or their own authorization logic. Do not remove those checks.

## Verify

Check the schedules:

```sql
select jobname, schedule, active
from cron.job
where jobname in (
  'tal-daily-full-sync-0700-wib',
  'wos-stats-sync-queue-worker'
)
order by jobname;
```

Check queue progress:

```sql
select resource_type, status, count(*) as jobs, max(updated_at) as latest_update
from public.wos_stats_sync_queue
where state_id = 3475
group by resource_type, status
order by resource_type, status;
```

Check latest snapshot refresh:

```sql
select resource_type, count(*) as snapshots, max(synced_at) as latest_sync
from public.wos_stats_api_snapshots
where state_id = 3475
group by resource_type
order by resource_type;
```

## Heroes refresh behavior

The full-sync function discovers valid numeric Chief IDs from the five tracked alliances and the canonical TAL roster. A Heroes snapshot older than two hours is eligible for refresh. Missing, completed, or failed queue records are re-queued when stale; jobs already queued or processing are left alone. The worker writes successful snapshots and retries temporary provider failures with backoff.

This keeps queue processing idempotent by the unique key `(state_id, resource_type, resource_key)`, without creating duplicate player records in `troops_power`.
