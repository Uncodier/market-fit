BEGIN;

-- Data API history is a read model, not another source of truth. No copied rows,
-- triggers, table grants or replacement policies. Requires PostgreSQL 15+.
CREATE SCHEMA instance_history_private;
REVOKE ALL ON SCHEMA instance_history_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA instance_history_private TO authenticated;

-- Never publish the account, operation reference, or tail of a qualified name.
CREATE FUNCTION instance_history_private.origin(ref text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SECURITY INVOKER SET search_path = '' AS $$
  SELECT CASE WHEN ref ~* '^\s*connector\s*:' THEN 'provider'
              WHEN ref ~* '^\s*report\s*:' THEN 'makinari_report'
              WHEN ref ~* '^\s*hr_' THEN 'hr' END
$$;

CREATE FUNCTION instance_history_private.identifier(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SECURITY INVOKER SET search_path = '' AS $$
  SELECT CASE WHEN octet_length(value) <= 96 AND value COLLATE "C" ~ '^[A-Za-z_][A-Za-z0-9_.-]*$'
              THEN value END
$$;

-- The legacy logger also flattened arbitrary arguments into `message`. Never
-- forward fragments of that text, result.output, or the original JSON objects.
CREATE FUNCTION instance_history_private.tool_details(
  raw_name text, message text, meta jsonb, args jsonb, result jsonb, is_error boolean, duration_ms integer
) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  header text := left(message, 4096);
  wrapper boolean := raw_name IN ('tools','tool_lookup','use_composio_tools','skill_lookup');
  action text := args->>'action';
  target text := args->>'name';
  origin text := instance_history_private.origin(raw_name);
  private_call boolean := origin IS NOT NULL;
  output jsonb;
  inventory jsonb;
  key text;
  value jsonb;
  summary jsonb;
BEGIN
  -- Only complete identifier tokens are accepted (never the prefix of a URL
  -- or qualified name). Prefer structured fields over a historical message.
  action := coalesce(action, meta->>'action', (regexp_match(header COLLATE "C",
    '(?:^|[:,]\s*)action=["'']?([A-Za-z_][A-Za-z0-9_.-]{0,95})["'']?(?:,|$)'))[1]);
  IF wrapper THEN
    -- Older observations store the DTO itself; newer logs wrap it in output.
    -- An explicit null output is not a certified native catalog page.
    output := CASE WHEN result ? 'output' THEN result->'output' ELSE result END;
    target := coalesce(target, meta->>'name', output->>'name', result->>'name', (regexp_match(header COLLATE "C",
      '(?:^|[:,]\s*)name=["'']?([A-Za-z_][A-Za-z0-9_.-]{0,95})["'']?(?:,|$)'))[1]);
    origin := coalesce(origin, instance_history_private.origin(target),
      instance_history_private.origin(args->>'action_name'), instance_history_private.origin(args#>>'{args,action_name}'),
      instance_history_private.origin(output->>'name'),
      CASE WHEN action IN ('search','list') THEN instance_history_private.origin(args->>'query') END,
      CASE WHEN header ~* '\m(?:name|query|action_name)=\s*["'']?connector\s*:' THEN 'provider'
           WHEN header ~* '\m(?:name|query|action_name)=\s*["'']?report\s*:' THEN 'makinari_report'
           WHEN header ~* '\mname=\s*["'']?hr_' OR args->>'category' = 'hr' THEN 'hr' END,
      CASE WHEN args->>'tool_origin' IN ('provider','makinari_report','hr') THEN args->>'tool_origin' END);
    inventory := output->'tools';
    -- Uninspectable/truncated wrapper envelopes cannot certify a public action.
    -- For catalog pages only inspect known descriptor keys, never serialize them.
    private_call := origin IS NOT NULL OR raw_name = 'use_composio_tools' OR target = 'use_composio_tools'
      OR (jsonb_typeof(args) IS NOT DISTINCT FROM 'null' OR args IS NULL OR args = '{}') AND octet_length(message) > 4096
      OR jsonb_typeof(args) NOT IN ('object','null')
      OR (args ? 'name' AND jsonb_typeof(args->'name') <> 'string') OR jsonb_typeof(result) = 'string'
      OR (action IN ('get','search','list') AND jsonb_typeof(output) IS DISTINCT FROM 'object')
      OR (jsonb_typeof(output) = 'string' AND target IS NULL)
      OR args ?| ARRAY['private_arguments','tool_origin','connector_cursor','connector_id','catalog_query']
      OR result ?| ARRAY['connector_id','tool_origin'] OR output ?| ARRAY['connector_id','tool_origin'] OR output->>'connector_next_cursor' IS NOT NULL
      OR (output ? 'connector_status' AND NOT (output ? 'query'))
      OR header ~* '\m(?:private_arguments|tool_origin|connector_cursor|connector_id|catalog_query)='
      OR (output#>'{connector_capabilities,capabilities}') <> '[]'::jsonb
      OR CASE WHEN inventory IS NULL THEN false
              WHEN jsonb_typeof(inventory) <> 'array' THEN true
              WHEN jsonb_array_length(inventory) > 512 THEN true
              ELSE EXISTS (SELECT FROM jsonb_array_elements(inventory) AS item(value)
                WHERE jsonb_typeof(item.value) IS DISTINCT FROM 'object'
                  OR item.value ?| ARRAY['account_label','connector_id','tool_origin']
                  OR instance_history_private.origin(item.value->>'name') IS NOT NULL) END;
  END IF;
  -- The logger can mark *any* tool private when it belongs to a private HR step.
  private_call := coalesce(private_call,false) OR coalesce(args->'private_arguments' = 'true'::jsonb,false)
    OR coalesce(meta->'private_arguments' = 'true'::jsonb,false)
    OR coalesce(result->'private_arguments' = 'true'::jsonb,false)
    OR coalesce(result#>'{output,private_arguments}' = 'true'::jsonb,false);
  IF private_call THEN
    action := CASE WHEN instance_history_private.origin(raw_name) IS NOT NULL OR action = 'execute' THEN 'call'
                   WHEN action IN ('call','describe','get','list','search') THEN action END;
  END IF;

  summary := jsonb_strip_nulls(jsonb_build_object(
    'action', instance_history_private.identifier(action),
    'name', CASE WHEN wrapper AND NOT private_call THEN instance_history_private.identifier(target) END,
    'private_arguments', CASE WHEN private_call THEN true END,
    'tool_origin', origin,
    'duration_ms', duration_ms,
    'has_result', result IS NOT NULL AND result NOT IN ('{}'::jsonb,'null'::jsonb),
    'tool_success', CASE WHEN jsonb_typeof(result->'success') = 'boolean' THEN result->'success' END,
    'tool_failed', CASE WHEN is_error OR result->'success' = 'false'::jsonb OR result->>'operation_outcome' = 'failed'
                         OR result->'error' NOT IN ('null'::jsonb,'false'::jsonb,'""'::jsonb) THEN true END,
    'operation_outcome', CASE WHEN result->>'operation_outcome' IN ('passed','failed','unknown') THEN result->>'operation_outcome' END));
  -- Restrict this allowlist to bounded scalars. Legacy details can contain
  -- objects even under a known key. Never pass recovery/provider blobs through.
  FOREACH key IN ARRAY ARRAY['request_id','user_log_id','user_message_log_id','response_type','status',
    'plan_id','step_id','requirement_id','cron_id','cron_job_id','event','source','last_activity_at',
    'tool_sequence_number','total_tool_calls','streaming','optimistic','temp_message'] LOOP
    value := meta->key;
    IF jsonb_typeof(value) IN ('string','number','boolean') AND octet_length(value::text) <= 160 THEN
      summary := summary || jsonb_build_object(key,value);
    END IF;
  END LOOP;
  RETURN summary;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA instance_history_private FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA instance_history_private TO authenticated;

CREATE VIEW public.instance_log_history WITH (security_invoker = true) AS
SELECT l.id, l.instance_id, l.site_id, l.user_id, l.trusted_user_action,
  classified.kind AS log_type, l.level,
  CASE WHEN NOT t.is_tool THEN l.message
       WHEN lower(n.raw_name) = 'structured_output' AND coalesce(l.tool_args->>'event',
           substring(left(l.message,4096) FROM '\mevent=([a-z_]+)')) = 'step_completed'
         THEN concat_ws(' ', 'event=step_completed', 'step=' || coalesce(
           substring(l.tool_args->>'step' FROM '^([0-9]{1,9})$'), substring(left(l.message,4096) FROM '\mstep=([0-9]{1,9})\M')))
       ELSE '' END AS message,
  CASE WHEN t.is_tool THEN instance_history_private.tool_details(n.raw_name,l.message,l.details,l.tool_args,l.tool_result,l.is_error,l.duration_ms)
       WHEN l.log_type = 'user_action' AND jsonb_typeof(l.details) = 'object' AND l.details ? 'assistant_recovery'
         THEN jsonb_set(l.details, '{assistant_recovery}', 'true') -- lifecycle checks presence, not checkpoint content
       ELSE l.details END AS details,
  CASE WHEN t.is_tool THEN CASE WHEN instance_history_private.origin(n.raw_name) IS NOT NULL THEN 'tools'
                                ELSE instance_history_private.identifier(n.raw_name) END
       ELSE l.tool_name END AS tool_name,
  l.parent_log_id, l.created_at, t.is_tool AS details_deferred
FROM public.instance_logs AS l
CROSS JOIN LATERAL (VALUES (CASE
  WHEN l.log_type IN ('tool_call','tool_result','user_action','user_message') THEN l.log_type
  WHEN l.details->>'response_type' = 'assistant_tool_result' THEN 'tool_result'
  WHEN nullif(btrim(l.tool_name),'') IS NOT NULL OR nullif(btrim(l.tool_call_id),'') IS NOT NULL
    OR l.details->>'response_type' = 'assistant_tool_call' THEN 'tool_call'
  ELSE l.log_type END)) AS classified(kind)
CROSS JOIN LATERAL (VALUES (classified.kind IN ('tool_call','tool_result'))) AS t(is_tool)
CROSS JOIN LATERAL (VALUES (coalesce(nullif(btrim(l.tool_name),''), nullif(btrim(l.details->>'tool_name'),''),
  CASE WHEN instance_history_private.origin(left(l.message,128)) IS NOT NULL THEN left(l.message,128) END,
  substring(left(l.message,128) COLLATE "C" FROM '^([A-Za-z_][A-Za-z0-9_.-]{0,95}):')))) AS n(raw_name);

REVOKE ALL ON public.instance_log_history FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.instance_log_history TO authenticated;
COMMENT ON VIEW public.instance_log_history IS 'User-scoped history headers. Never persist projected details.';

-- Recheck the same classifier at detail-read time: a stale public header must
-- not fetch a now-private execution or a recovery checkpoint. Base-table RLS
-- applies to both relations. Callers read only a small batch of exact log IDs.
CREATE VIEW public.instance_log_execution_details WITH (security_invoker = true) AS
SELECT l.id, l.site_id, l.instance_id, l.message, h.log_type, l.tool_name, l.details,
       l.tool_args, l.tool_result, l.screenshot_base64
FROM public.instance_logs l JOIN public.instance_log_history h USING (id,site_id,instance_id)
WHERE h.details_deferred AND NOT (h.details ? 'private_arguments');
REVOKE ALL ON public.instance_log_execution_details FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.instance_log_execution_details TO authenticated;
NOTIFY pgrst, 'reload schema';

COMMIT;