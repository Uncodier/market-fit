-- Companion to 20261215230000. A custom plan can prove the fixed predicates
-- before checking the shape-specific recovery conditions and cap. Only one
-- entry per RUNNING trusted user action, not one entry per log. Both scans
-- can walk the same btree in opposite directions. No JSON index keys/INCLUDE.
-- Don't encode lease, respawn limits, timers or a creation-time window here:
-- stranded/independent and deployed/older versions differ on those predicates.
-- The fixed-column companion remains usable when even JSON names are bound.
--
-- Run this statement separately in autocommit. Same off-peak preflight,
-- lock_timeout=5s, statement_timeout=15min, disk/WAL/lag/snapshot monitoring
-- as 20261215230000. This is another two passes of instance_logs, not a table
-- rewrite. Sequential builds only. Writes continue; updates to details must
-- recheck membership, including transitions to/from running. If this build
-- fails, leave the valid companion alone. Check pg_get_indexdef and
-- pg_index.indisready/indisvalid; remove an invalid build before retrying.
-- Forward rollback (standalone): DROP INDEX CONCURRENTLY public.idx_instance_logs_recovery_running;
CREATE INDEX CONCURRENTLY idx_instance_logs_recovery_running
  ON public.instance_logs (created_at, id)
  WHERE trusted_user_action AND log_type = 'user_action' AND details->>'status' = 'running';