BEGIN;

-- A Files tab needs revision metadata, not the output of every tool dispatcher.
-- Only descend through known success envelopes; never recursively search documents or arguments.
CREATE FUNCTION instance_history_private.file_receipt(p_tool text, p_instance uuid, p_output jsonb)
RETURNS TABLE(file_id text, name text, version integer, archive_url text, download_url text)
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE ROWS 1 SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  envelope jsonb := p_output;
  identified boolean := p_tool IN ('write_cloud_file','deliver_file');
  v numeric;
  prefix text;
  allowed_urls text[];
BEGIN
  IF NOT identified AND p_tool <> 'tools' THEN RETURN; END IF;
  FOR depth IN 1..8 LOOP
    IF jsonb_typeof(envelope) IS DISTINCT FROM 'object'
        OR envelope->'ok' = 'false'::jsonb OR envelope->'success' = 'false'::jsonb
        OR envelope->>'state' = 'conflict'
        OR coalesce(envelope->'error', 'null'::jsonb) NOT IN ('null'::jsonb,'false'::jsonb,'""'::jsonb,'0'::jsonb) THEN RETURN; END IF;
    IF NOT identified AND jsonb_typeof(envelope->'name') = 'string' THEN
      IF envelope->>'name' NOT IN ('write_cloud_file','deliver_file') THEN RETURN; END IF;
      identified := true;
    END IF;
    IF jsonb_typeof(envelope->'file_id') = 'string' AND jsonb_typeof(envelope->'version') = 'number' THEN
      v := (envelope->>'version')::numeric;
      IF NOT identified OR envelope->'saved' = 'false'::jsonb OR envelope->>'instance_id' IS DISTINCT FROM p_instance::text
          OR v <> trunc(v) OR v NOT BETWEEN 1 AND 2147483647
          OR envelope->>'file_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN; END IF;
      file_id := envelope->>'file_id'; version := v::integer;
      IF jsonb_typeof(envelope->'name') = 'string' THEN name := left(envelope->>'name', 512); END IF;
      -- Emit only a local URL for this exact file and revision, never an
      -- external URL, arbitrary query field, or a credential disguised as a URL.
      prefix := '/api/robots/instance/' || p_instance || '/cloud-files/' || file_id || '?';
      allowed_urls := ARRAY[prefix || 'version=' || version || '&format=zip', prefix || 'version=' || version || '&format=text',
        prefix || 'format=zip&version=' || version, prefix || 'format=text&version=' || version];
      IF envelope->>'archive_url' = ANY(allowed_urls) THEN archive_url := envelope->>'archive_url'; END IF;
      IF envelope->>'download_url' = ANY(allowed_urls) THEN download_url := envelope->>'download_url'; END IF;
      IF archive_url IS NOT NULL OR download_url IS NOT NULL THEN RETURN NEXT; END IF;
      RETURN;
    END IF;
    envelope := coalesce(nullif(envelope->'output','null'::jsonb), nullif(envelope->'result','null'::jsonb), envelope->'data');
  END LOOP;
END $$;

CREATE VIEW public.instance_log_file_receipts WITH (security_invoker = true) AS
SELECT l.id, l.site_id, l.instance_id, l.created_at, r.file_id, r.name, r.version, r.archive_url, r.download_url
FROM public.instance_logs l
CROSS JOIN LATERAL instance_history_private.file_receipt(l.tool_name, l.instance_id, l.tool_result) r
WHERE l.tool_name IN ('tools','deliver_file','write_cloud_file') AND l.tool_result IS NOT NULL
  AND l.log_type NOT IN ('user_action','user_message') AND l.is_error IS NOT TRUE
  -- Classify only successful receipt candidates, not every dispatcher in the
  -- log. Depend on the lateral row so the planner cannot push this test ahead
  -- of receipt extraction. The detail view uses the same privacy decision.
  AND CASE WHEN r.file_id IS NOT NULL THEN
    NOT (instance_history_private.tool_details(l.tool_name,l.message,l.details,l.tool_args,l.tool_result,l.is_error,l.duration_ms) ? 'private_arguments')
    ELSE false END;

REVOKE ALL ON public.instance_log_file_receipts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.instance_log_file_receipts TO authenticated;
REVOKE ALL ON FUNCTION instance_history_private.file_receipt(text,uuid,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION instance_history_private.file_receipt(text,uuid,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;