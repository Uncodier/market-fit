BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog;

-- Change the service-only read projection, not settings or the shared capacity
-- allocator. In particular, use the same billing row the projection already read:
-- an expired, still-attached Credits Monthly license can look like Commission
-- to effective_site_plan, but must not acquire Commission's legacy senders.
DO $migration$
DECLARE
  sig constant regprocedure := 'public.get_site_licensed_resources(uuid)'::regprocedure;
  body text := pg_get_functiondef(sig);
  decl constant text := 'result_channels jsonb;';
  return_start constant text := $old$RETURN jsonb_build_object('social_media',social_result,'channels',$old$;
BEGIN
  IF has_function_privilege('anon',sig,'EXECUTE') OR has_function_privilege('authenticated',sig,'EXECUTE')
    OR NOT has_function_privilege('service_role',sig,'EXECUTE')
    OR strpos(body,'WHEN ''credits'' THEN 3')=0
    OR strpos(body,$old$jsonb_set(result_channels,'{connections}',agent_result)$old$)=0
    OR array_length(string_to_array(body,decl),1) IS DISTINCT FROM 2
    OR array_length(string_to_array(body,return_start),1) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'Review licensed resources projection and permissions before installing channel defaults';
  END IF;

  body := replace(body,decl,decl || ' legacy_channels_allowed boolean;');
  body := replace(body,return_start,$new$legacy_channels_allowed := coalesce(b.plan IN (
    'commission','free','toolbox','engine','foundry','enterprise'),false);
  IF NOT legacy_channels_allowed THEN
    -- Preserve both the presence and JSON value of each Web key. Never copy
    -- raw connections: the return below always supplies the licensed array.
    SELECT coalesce(jsonb_object_agg(k,result_channels->k),'{}'::jsonb) INTO result_channels
      FROM (VALUES ('web'),('website_chat')) AS web_keys(k) WHERE result_channels ? k;
  END IF;
  RETURN jsonb_build_object('legacy_channels_allowed',legacy_channels_allowed,'social_media',social_result,'channels',$new$);
  EXECUTE body; -- CREATE OR REPLACE preserves identity, owner and existing ACL.
END;
$migration$;

NOTIFY pgrst, 'reload schema';
COMMIT;