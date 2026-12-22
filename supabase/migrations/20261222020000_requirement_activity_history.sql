-- Only add bounded correlation fields to the existing redacted tool headers.
-- Keep the column list, invoker RLS, existing grants and lazy detail views.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE VIEW public.instance_log_history WITH (security_invoker = true) AS
SELECT l.id, l.instance_id, l.site_id, l.user_id, l.trusted_user_action,
  classified.kind AS log_type, l.level,
  CASE WHEN NOT t.is_tool THEN l.message
       WHEN lower(n.raw_name) = 'structured_output' AND coalesce(l.tool_args->>'event',
            substring(left(l.message,4096) FROM '\mevent=([a-z_]+)')) = 'step_completed'
         THEN concat_ws(' ', 'event=step_completed', 'step=' || coalesce(
           substring(l.tool_args->>'step' FROM '^([0-9]{1,9})$'), substring(left(l.message,4096) FROM '\mstep=([0-9]{1,9})\M')))
       ELSE '' END AS message,
  CASE WHEN t.is_tool THEN instance_history_private.tool_details(n.raw_name,l.message,l.details,l.tool_args,l.tool_result,l.is_error,l.duration_ms)
       || CASE WHEN l.details->>'execution_mode'='requirement' THEN jsonb_strip_nulls(jsonb_build_object(
         'execution_mode','requirement',
         'session_id',CASE WHEN l.details->>'session_id' COLLATE "C" ~ '^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$' THEN l.details->>'session_id' END,
         'run_id',CASE WHEN l.details->>'run_id' COLLATE "C" ~ '^agent-cron-[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$' THEN l.details->>'run_id' END,
         'execution_generation',CASE WHEN jsonb_typeof(l.details->'execution_generation')='number'
           AND l.details->>'execution_generation' ~ '^[0-9]{1,9}$' THEN l.details->'execution_generation' END,
         'tool_call_id',CASE WHEN l.tool_call_id COLLATE "C" ~ '^[A-Za-z0-9_-]{1,160}$' THEN l.tool_call_id END
       )) ELSE '{}'::jsonb END
       WHEN l.log_type = 'user_action' AND jsonb_typeof(l.details) = 'object' AND l.details ? 'assistant_recovery'
         THEN jsonb_set(l.details, '{assistant_recovery}', 'true')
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
COMMIT;