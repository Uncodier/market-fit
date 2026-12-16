-- Frozen dependency from API/20261126020000_ask_linked_records.sql. Keep the
-- actual table, function and trigger together: tests advance it by ingesting
-- actions, never by emulating admission with a second latest-log query.
CREATE TABLE connector_result_private.record_turn_heads (
  instance_id uuid PRIMARY KEY REFERENCES public.remote_instances ON DELETE CASCADE,
  action_id uuid NOT NULL, created_at timestamptz NOT NULL
);
ALTER TABLE connector_result_private.record_turn_heads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON connector_result_private.record_turn_heads FROM PUBLIC, anon, authenticated, service_role, connector_result_reader;
CREATE FUNCTION connector_result_private.advance_record_turn() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT (current_setting('role') IN ('postgres','service_role','supabase_admin') OR
    (current_setting('role')='none' AND session_user=current_user)) THEN RETURN NULL; END IF;
  INSERT INTO connector_result_private.record_turn_heads AS h VALUES (NEW.instance_id,NEW.id,NEW.created_at)
    ON CONFLICT (instance_id) DO UPDATE SET action_id=EXCLUDED.action_id, created_at=EXCLUDED.created_at
    WHERE (h.created_at,h.action_id)<(EXCLUDED.created_at,EXCLUDED.action_id);
  RETURN NULL;
END $$;
CREATE TRIGGER ask_record_head AFTER INSERT ON public.instance_logs FOR EACH ROW
  WHEN (NEW.log_type='user_action' AND NEW.trusted_user_action) EXECUTE FUNCTION connector_result_private.advance_record_turn();