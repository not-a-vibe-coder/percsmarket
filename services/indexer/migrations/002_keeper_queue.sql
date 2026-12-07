-- One *queued* job per (kind, target); finished jobs are deleted and failures
-- are re-queued with backoff, so history rows can no longer collide.
alter table keeper_jobs drop constraint if exists keeper_jobs_kind_target_status_key;
create unique index if not exists keeper_jobs_one_queued on keeper_jobs(kind, target) where status = 'queued';
