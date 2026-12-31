-- Standalone autocommit migration. Check disk/WAL headroom and long-running
-- snapshots before building. Inspect indisvalid/indisready before retrying.
-- Forward rollback: DROP INDEX CONCURRENTLY public.idx_instance_logs_history_cursor;
CREATE INDEX CONCURRENTLY idx_instance_logs_history_cursor
  ON public.instance_logs (instance_id, created_at DESC, id DESC);