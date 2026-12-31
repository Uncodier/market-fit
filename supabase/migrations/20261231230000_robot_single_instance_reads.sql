-- A request can suggest a single parent to check once per statement. It cannot
-- authorize that parent, choose its site, or change which other rows are visible.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
SET LOCAL search_path = public, pg_temp;

LOCK TABLE public.instance_logs, public.requirement_status IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE expected record;
BEGIN
  FOR expected IN SELECT * FROM (VALUES
    ('instance_logs', 'instance_ownership_select', '95e3727e405d118725343b6f818d0cf2'),
    ('instance_logs', 'procurement_workflow_read_guard', 'b425d3fbec92dd625b74755724446ba9'),
    ('requirement_status', 'instance_ownership_select', '076285d3726442e8998acae4b0680c07')
  ) AS baseline(relation, policy_name, fingerprint) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
      WHERE c.oid=('public.'||expected.relation)::regclass AND c.relrowsecurity
        AND p.polname=expected.policy_name AND NOT p.polpermissive AND p.polcmd='r'
        AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='authenticated')]
        AND p.polwithcheck IS NULL AND md5(pg_get_expr(p.polqual,p.polrelid))=expected.fingerprint
    ) THEN RAISE EXCEPTION 'Unexpected Robots policy: %.%', expected.relation, expected.policy_name;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.remote_instances'::regclass
    AND contype='p' AND conkey=ARRAY[(SELECT attnum FROM pg_attribute
      WHERE attrelid='public.remote_instances'::regclass AND attname='id')])
    OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.remote_instances'::regclass)
  THEN RAISE EXCEPTION 'Expected a unique RLS-protected instance parent'; END IF;
END $$;

CREATE FUNCTION instance_history_private.requested_instance() RETURNS uuid
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT CASE WHEN hint ~ '^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$'
    THEN hint::uuid END
  FROM (SELECT nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-robot-instance' AS hint) h
$$;
REVOKE ALL ON FUNCTION instance_history_private.requested_instance() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION instance_history_private.requested_instance() TO authenticated;

-- Uncorrelated scalar subqueries become InitPlans. The unique parent is still
-- read as the caller, including sharing, location and procurement policies.
-- Both keys must match. Missing/hidden parent => NULL, which cannot grant access.
ALTER POLICY instance_ownership_select ON public.instance_logs USING (
  CASE WHEN instance_id = (SELECT instance_history_private.requested_instance()) THEN
    site_id = (SELECT p.site_id FROM public.remote_instances p
      WHERE p.id = (SELECT instance_history_private.requested_instance()))
  ELSE EXISTS (SELECT 1 FROM public.remote_instances parent
    WHERE parent.id = instance_logs.instance_id AND parent.site_id = instance_logs.site_id) END
);

-- Do not infer child procurement access from the parent's candidate check.
ALTER POLICY procurement_workflow_read_guard ON public.instance_logs USING (
  CASE WHEN instance_id = (SELECT instance_history_private.requested_instance()) THEN
    site_id = (SELECT p.site_id FROM public.remote_instances p
      WHERE p.id = (SELECT instance_history_private.requested_instance())
        AND public.procurement_workflow_rls_read(p.site_id,p.id))
  ELSE public.procurement_workflow_rls_read(site_id,instance_id) END
);

ALTER POLICY instance_ownership_select ON public.requirement_status USING (
  CASE WHEN instance_id = (SELECT instance_history_private.requested_instance()) THEN
    site_id = (SELECT p.site_id FROM public.remote_instances p
      WHERE p.id = (SELECT instance_history_private.requested_instance())
        AND public.user_can(p.site_id,'select') IS TRUE)
  ELSE (instance_id IS NULL OR EXISTS (SELECT 1 FROM public.remote_instances parent
    WHERE parent.id = requirement_status.instance_id AND parent.site_id = requirement_status.site_id))
    AND public.user_can(site_id,'select') IS TRUE END
);
COMMIT;