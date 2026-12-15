-- Forward only. Preserve the optimized historical read branch and all other RLS.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, pg_temp;
CREATE SCHEMA instance_acl;
REVOKE ALL ON SCHEMA instance_acl FROM PUBLIC, anon, authenticated, service_role;
CREATE ROLE instance_acl_reader NOLOGIN NOCREATEROLE NOCREATEDB INHERIT;
CREATE ROLE instance_acl_candidate NOLOGIN NOCREATEROLE NOCREATEDB INHERIT;
GRANT authenticated TO instance_acl_reader, instance_acl_candidate;
GRANT instance_acl_reader, instance_acl_candidate TO CURRENT_USER;
GRANT USAGE ON SCHEMA instance_acl TO authenticated;

CREATE TABLE instance_acl.grants (
  instance_id uuid NOT NULL REFERENCES public.remote_instances ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.site_members ON DELETE CASCADE,
  site_id uuid NOT NULL, user_id uuid NOT NULL, PRIMARY KEY(instance_id,member_id)
);
CREATE INDEX ON instance_acl.grants(user_id,site_id,instance_id);
CREATE TABLE instance_acl.receipts (
  log_id uuid NOT NULL REFERENCES public.instance_logs ON DELETE CASCADE,
  user_id uuid NOT NULL, PRIMARY KEY(log_id,user_id)
);
REVOKE ALL ON ALL TABLES IN SCHEMA instance_acl FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE public.site_members ADD COLUMN instance_access_revision bigint NOT NULL DEFAULT 0;
CREATE FUNCTION instance_acl.guard_revision() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF current_user IN ('anon','authenticated') AND NEW.instance_access_revision IS DISTINCT FROM
    (CASE WHEN TG_OP='INSERT' THEN 0 ELSE OLD.instance_access_revision END) THEN
    RAISE insufficient_privilege USING MESSAGE='Access revision is server managed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_instance_access_revision BEFORE INSERT OR UPDATE OF instance_access_revision ON public.site_members
  FOR EACH ROW EXECUTE FUNCTION instance_acl.guard_revision();
CREATE FUNCTION instance_acl.bump_revision() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  UPDATE public.site_members SET instance_access_revision=instance_access_revision+1
    WHERE id=CASE WHEN TG_OP='DELETE' THEN OLD.member_id ELSE NEW.member_id END;
  RETURN NULL;
END $$;
CREATE TRIGGER bump_revision AFTER INSERT OR DELETE ON instance_acl.grants
  FOR EACH ROW EXECUTE FUNCTION instance_acl.bump_revision();

-- Only newly persisted actions are attributable. Never certify historical logs
-- or let a browser transplant an admitted author's identity/text onto another ID.
ALTER TABLE public.instance_logs ADD COLUMN mention_author_id uuid;
CREATE FUNCTION instance_acl.bind_message() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    NEW.mention_author_id := CASE WHEN NEW.log_type='user_action' AND
      (current_user IN ('service_role','postgres','supabase_admin') OR NEW.user_id=auth.uid()) THEN NEW.user_id END;
  ELSIF NEW.mention_author_id IS DISTINCT FROM OLD.mention_author_id OR
    (OLD.mention_author_id IS NOT NULL AND ROW(NEW.id,NEW.instance_id,NEW.site_id,NEW.user_id,NEW.log_type,NEW.message)
      IS DISTINCT FROM ROW(OLD.id,OLD.instance_id,OLD.site_id,OLD.user_id,OLD.log_type,OLD.message)) THEN
    RAISE insufficient_privilege USING MESSAGE='Mention message identity is immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bind_message BEFORE INSERT OR UPDATE ON public.instance_logs
  FOR EACH ROW EXECUTE FUNCTION instance_acl.bind_message();

-- Uncorrelated actor-only set. A stale grant cannot follow a transferred
-- instance, replacement membership or reassigned membership identity.
CREATE FUNCTION instance_acl.my_grants() RETURNS TABLE(site_id uuid,instance_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT g.site_id,g.instance_id FROM instance_acl.grants g JOIN public.site_members m
    ON (m.id,m.site_id,m.user_id)=(g.member_id,g.site_id,g.user_id)
    WHERE g.user_id=(SELECT auth.uid()) AND m.status='active' AND NOT m.license_suspended
      AND NOT m.manually_disabled AND public.user_can(m.site_id,'select') IS TRUE
      AND (m.role IN ('owner','admin') OR NOT ('aiWorkspace'=ANY(m.blocked_screens)))
      AND (SELECT auth.jwt()->>'is_anonymous') IS DISTINCT FROM 'true'
$$;
REVOKE ALL ON FUNCTION instance_acl.my_grants() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION instance_acl.my_grants() TO authenticated;

-- Preserve other restrictive policies even in the hypothetical recipient probe.
-- The probe branch is reachable ONLY as the dedicated NOLOGIN role, inside the
-- fixed candidate query below. Ordinary reads never use this role.
DO $$ DECLARE old_predicate text;
BEGIN
  SELECT pg_get_expr(polqual,polrelid) INTO STRICT old_predicate FROM pg_policy
    WHERE polrelid='public.remote_instances'::regclass AND polname='instance_ownership_select'
    AND NOT polpermissive AND polcmd='r' AND polroles=ARRAY['authenticated'::regrole::oid];
  EXECUTE format('ALTER POLICY instance_ownership_select ON public.remote_instances USING ((%s) OR
    (NOT is_archived AND (site_id,id) IN (SELECT g.site_id,g.instance_id FROM instance_acl.my_grants() g)) OR
    (current_user = %L AND id::text=(SELECT auth.jwt()->>%L) AND public.user_can(site_id,%L) IS TRUE))',
    old_predicate,'instance_acl_candidate','instance_acl_candidate_id','select');
END $$;

-- A grant is read-only. Existing child policies resolve their visible parent
-- on writes too, so retain the *pre-grant* parent condition on those paths.
CREATE FUNCTION instance_acl.original_parent(i uuid,s uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT EXISTS (SELECT FROM public.remote_instances p WHERE (p.id,p.site_id)=(i,s)
    AND public.instance_row_access(p.site_id,p.user_id,p.created_by))
$$;
REVOKE ALL ON FUNCTION instance_acl.original_parent(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION instance_acl.original_parent(uuid,uuid) TO authenticated;
DO $$ DECLARE t text; guard text; op text;
BEGIN
  FOREACH t IN ARRAY ARRAY['instance_logs','instance_artifacts','instance_context_memories','instance_context_state',
    'instance_nodes','instance_pending_work','instance_plans','assets','workflow_runs','workflow_triggers','cloud_files',
    'cloud_file_operations','requirement_status','remote_sessions','automation_auth_sessions','site_secrets',
    'catalog_item_requirements','instance_node_contexts','instance_plan_step_infrastructure_events'] LOOP
    IF to_regclass('public.'||t) IS NULL THEN CONTINUE; END IF;
    guard := CASE t WHEN 'instance_node_contexts' THEN
      'EXISTS (SELECT FROM public.instance_nodes n WHERE n.id=target_node_id AND n.site_id=instance_node_contexts.site_id AND instance_acl.original_parent(n.instance_id,n.site_id)) AND
       EXISTS (SELECT FROM public.instance_nodes n WHERE n.id=context_node_id AND n.site_id=instance_node_contexts.site_id AND instance_acl.original_parent(n.instance_id,n.site_id))'
      WHEN 'instance_plan_step_infrastructure_events' THEN
      'EXISTS (SELECT FROM public.instance_plans p WHERE p.id=plan_id AND instance_acl.original_parent(p.instance_id,p.site_id))'
      ELSE 'instance_id IS NULL OR instance_acl.original_parent(instance_id,site_id)' END;
    FOREACH op IN ARRAY ARRAY['SELECT','UPDATE','INSERT','DELETE'] LOOP
      IF op='SELECT' AND t NOT IN ('site_secrets','remote_sessions','automation_auth_sessions') THEN CONTINUE; END IF;
      EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR %s TO authenticated %s %s',
        'instance_share_'||lower(op),t,op,
        CASE WHEN op<>'INSERT' THEN 'USING ('||guard||')' ELSE '' END,
        CASE WHEN op IN ('UPDATE','INSERT') THEN 'WITH CHECK ('||guard||')' ELSE '' END);
    END LOOP;
  END LOOP;
END $$;

-- These are the only functions owned by the non-owner reader. It inherits the
-- exact authenticated parent/log policies, not a privileged approximation. All
-- probes are private; no user can change identity through a callable helper.
CREATE FUNCTION instance_acl.scope(i uuid) RETURNS TABLE(s uuid, manager boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT p.site_id, (scope->>'role' IN ('owner','admin') AND public.user_can(p.site_id,'update') IS TRUE
    AND public.instance_row_access(p.site_id,p.user_id,p.created_by) IS TRUE)
    FROM public.remote_instances p CROSS JOIN LATERAL public.read_workspace_screen_scope(p.site_id) scope
    WHERE p.id=i AND NOT p.is_archived AND scope->>'location_restricted'='false'
      AND (scope->>'role' IN ('owner','admin') OR NOT (scope->'blocked_screens' ? 'aiWorkspace'))
$$;
CREATE FUNCTION instance_acl.message(i uuid,s uuid,l uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT message FROM public.instance_logs WHERE (id,instance_id,site_id)=(l,i,s) AND log_type='user_action'
    AND user_id=auth.uid() AND mention_author_id=auth.uid()
$$;
CREATE FUNCTION instance_acl.candidate_visible(i uuid,s uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT FROM public.remote_instances p WHERE (p.id,p.site_id)=(i,s) AND NOT p.is_archived)
$$;
-- Use PostgREST's ordinary transaction-local claims, not custom function SET
-- parameters (unsupported for managed role owners). Rolling back this inner
-- block restores the exact caller settings even on errors or nested calls.
CREATE FUNCTION instance_acl.recipient(i uuid,s uuid,u uuid) RETURNS TABLE(eligible boolean,allowed boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE scope jsonb;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','is_anonymous',false,'instance_acl_candidate_id',i)::text,true),
    set_config('request.jwt.claim.sub',u::text,true),set_config('request.jwt.claim.role','authenticated',true);
    scope := public.read_workspace_screen_scope(s);
    eligible := false;
    allowed := false;
    IF scope->>'location_restricted' = 'false' AND (scope->>'role' IN ('owner','admin') OR NOT (scope->'blocked_screens' ? 'aiWorkspace')) THEN
      SELECT EXISTS (SELECT FROM public.remote_instances p WHERE (p.id,p.site_id)=(i,s) AND NOT p.is_archived) INTO allowed;
      eligible := allowed OR instance_acl.candidate_visible(i,s);
    END IF;
    RAISE SQLSTATE 'ZIM01' USING MESSAGE='Restore caller claims';
  EXCEPTION WHEN SQLSTATE 'ZIM01' THEN NULL;
  END;
  RETURN NEXT;
END $$;
GRANT CREATE ON SCHEMA instance_acl TO instance_acl_reader, instance_acl_candidate;
ALTER FUNCTION instance_acl.candidate_visible(uuid,uuid) OWNER TO instance_acl_candidate;
ALTER FUNCTION instance_acl.scope(uuid) OWNER TO instance_acl_reader;
ALTER FUNCTION instance_acl.message(uuid,uuid,uuid) OWNER TO instance_acl_reader;
ALTER FUNCTION instance_acl.recipient(uuid,uuid,uuid) OWNER TO instance_acl_reader;
CREATE FUNCTION instance_acl.assert_original_parent(i uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM public.remote_instances p WHERE p.id=i
    AND public.instance_row_access(p.site_id,p.user_id,p.created_by)) THEN
    RAISE insufficient_privilege USING MESSAGE='Instance mutation denied';
  END IF;
END $$;
ALTER FUNCTION instance_acl.assert_original_parent(uuid) OWNER TO instance_acl_reader;
REVOKE CREATE ON SCHEMA instance_acl FROM instance_acl_reader, instance_acl_candidate;

-- These installed browser-callable definer RPCs mutate using an owner/admin
-- check; the wrapper's public OID, body, existing scope checks, grants and
-- lock order must survive. Prepend the missing RLS read to the exact location
-- wrapper, including the deletion-scope check performed again after locking.
-- A different installed definition requires explicit review, not replacement.
DO $$ DECLARE f record; target_oid regprocedure; body text; definition text; prefix text;
BEGIN
  FOR f IN SELECT * FROM (VALUES
    ('public.get_robot_instance_deletion_scope(uuid)','original_4272421($1)'),
    ('public.delete_robot_instance_with_requirements(uuid,uuid[],text,text,text)','original_4272425($1,$2,$3,$4,$5)'),
    ('public.cancel_quiescent_instance_plan(uuid,uuid)','original_4379393($1,$2)')
  ) AS wrappers(signature,callee) LOOP
    target_oid:=to_regprocedure(f.signature);
    IF target_oid IS NULL THEN CONTINUE; END IF;
    SELECT prosrc,pg_get_functiondef(target_oid) INTO body,definition FROM pg_proc p WHERE p.oid=target_oid AND p.prosecdef;
    prefix:='BEGIN PERFORM public.location_acl_assert_unscoped_rpc(); ';
    IF body IS DISTINCT FROM prefix||'RETURN location_acl_private.'||f.callee||'; END' THEN
      RAISE EXCEPTION 'Review installed instance mutation RPC: %', f.signature;
    END IF;
    EXECUTE replace(definition,body,replace(body,prefix,prefix||'PERFORM instance_acl.assert_original_parent(p_instance_id); '));
  END LOOP;
END $$;

-- Minimal projected identity, no profile record, membership settings or address
-- list. A primary owner is a member even without a site_members row.
CREATE FUNCTION instance_acl.members(i uuid,s uuid,target uuid)
RETURNS TABLE(user_id uuid,member_id uuid,display_name text,has_access boolean,explicit_access boolean)
LANGUAGE sql VOLATILE SET search_path='' AS $$
  WITH candidates AS MATERIALIZED (
    SELECT m.user_id,m.id,coalesce(nullif(btrim(m.name),''),nullif(btrim(p.name),''),m.email) AS label
    FROM public.site_members m LEFT JOIN public.profiles p ON p.id=m.user_id
    WHERE m.site_id=s AND m.user_id IS NOT NULL AND m.status='active' AND NOT m.manually_disabled AND NOT m.license_suspended
      AND (target IS NULL OR m.user_id=target) AND NOT EXISTS (SELECT FROM public.sites a WHERE a.id=s AND a.user_id=m.user_id)
    UNION ALL SELECT a.user_id,NULL,coalesce(nullif(btrim(p.name),''),p.email,'Site owner')
      FROM public.sites a LEFT JOIN public.profiles p ON p.id=a.user_id WHERE a.id=s AND (target IS NULL OR a.user_id=target)
  ) SELECT c.user_id,c.id,c.label,r.allowed,EXISTS(SELECT FROM instance_acl.grants g
      WHERE (g.instance_id,g.site_id,g.user_id,g.member_id)=(i,s,c.user_id,c.id))
    FROM candidates c CROSS JOIN LATERAL instance_acl.recipient(i,s,c.user_id) r WHERE r.eligible AND c.label<>''
$$;
CREATE FUNCTION public.list_instance_access_members(p_instance_id uuid)
RETURNS TABLE(user_id uuid,display_name text,has_access boolean,explicit_access boolean,can_manage boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE scope record;
BEGIN
  SELECT * INTO scope FROM instance_acl.scope(p_instance_id);
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Instance access denied'; END IF;
  RETURN QUERY SELECT m.user_id,m.display_name,m.has_access,m.explicit_access,scope.manager FROM
    instance_acl.members(p_instance_id,scope.s,NULL) m ORDER BY m.display_name,m.user_id;
END $$;

-- Lock before authorization/receipt checks. Concurrent retries and revocations
-- of the same pair serialize; a replay never restores an already revoked grant.
CREATE FUNCTION instance_acl.lock_pair(i uuid,u uuid) RETURNS void LANGUAGE sql SET search_path='' AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('instance-acl:'||i::text||':'||u::text,0))
$$;
CREATE FUNCTION public.set_instance_member_access(p_instance_id uuid,p_user_id uuid,p_granted boolean)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE scope record; member record;
BEGIN
  IF p_granted IS NULL OR p_user_id IS NULL THEN RAISE invalid_parameter_value; END IF;
  PERFORM instance_acl.lock_pair(p_instance_id,p_user_id);
  SELECT * INTO scope FROM instance_acl.scope(p_instance_id);
  IF NOT FOUND OR scope.manager IS DISTINCT FROM true THEN RAISE insufficient_privilege USING MESSAGE='Instance access denied'; END IF;
  IF NOT p_granted THEN
    DELETE FROM instance_acl.grants WHERE (instance_id,site_id,user_id)=(p_instance_id,scope.s,p_user_id);
    RETURN;
  END IF;
  SELECT * INTO member FROM instance_acl.members(p_instance_id,scope.s,p_user_id);
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Member unavailable'; END IF;
  IF NOT member.has_access THEN
    INSERT INTO instance_acl.grants VALUES (p_instance_id,member.member_id,scope.s,p_user_id) ON CONFLICT DO NOTHING;
  END IF;
END $$;
CREATE FUNCTION public.notify_instance_mention(p_instance_id uuid,p_log_id uuid,p_user_id uuid,p_extend_access boolean)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE scope record; member record; body text; escaped text;
BEGIN
  IF p_extend_access IS NULL OR p_user_id IS NULL OR auth.uid() IS NOT DISTINCT FROM p_user_id THEN RAISE invalid_parameter_value; END IF;
  PERFORM instance_acl.lock_pair(p_instance_id,p_user_id);
  SELECT * INTO scope FROM instance_acl.scope(p_instance_id);
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Instance access denied'; END IF;
  body := instance_acl.message(p_instance_id,scope.s,p_log_id);
  IF body IS NULL THEN RAISE insufficient_privilege USING MESSAGE='Mention message unavailable'; END IF;
  IF EXISTS (SELECT FROM instance_acl.receipts WHERE (log_id,user_id)=(p_log_id,p_user_id)) THEN RETURN; END IF;
  SELECT * INTO member FROM instance_acl.members(p_instance_id,scope.s,p_user_id);
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Member unavailable'; END IF;
  -- Escape literal roster names before adding token boundaries. Never evaluate a
  -- recipient-controlled regex (email fallback and punctuation are valid names).
  escaped := regexp_replace(member.display_name, '([\\.\^$|()\[\]{}*+?])', '\\\1','g');
  IF body !~ ('(^|[[:space:]])@'||escaped||'($|[^[:alnum:]_])') THEN
    RAISE insufficient_privilege USING MESSAGE='Message does not contain this mention';
  END IF;
  IF NOT member.has_access THEN
    IF NOT p_extend_access OR scope.manager IS DISTINCT FROM true THEN RAISE insufficient_privilege USING MESSAGE='Member lacks access'; END IF;
    INSERT INTO instance_acl.grants VALUES (p_instance_id,member.member_id,scope.s,p_user_id) ON CONFLICT DO NOTHING;
  END IF;
  -- Receipts outlive inbox deletion. Fixed text contains no historical message
  -- content or instance name; the destination always reauthorizes the recipient.
  INSERT INTO instance_acl.receipts VALUES(p_log_id,p_user_id);
  INSERT INTO public.notifications(title,message,type,is_read,action_url,related_entity_type,related_entity_id,site_id,user_id)
    VALUES ('You were mentioned','You were mentioned in an AI Workspace message.','info',false,
      '/robots?instance='||p_instance_id::text,'instance',p_instance_id,scope.s,p_user_id);
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA instance_acl FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION instance_acl.candidate_visible(uuid,uuid) TO instance_acl_reader;
GRANT EXECUTE ON FUNCTION instance_acl.my_grants(), instance_acl.original_parent(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.list_instance_access_members(uuid),public.set_instance_member_access(uuid,uuid,boolean),
  public.notify_instance_mention(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
-- Release gate: activate the two mutation RPCs in a later migration only after
-- web and upstream execution paths enforce inherited (not share-only) access.
GRANT EXECUTE ON FUNCTION public.list_instance_access_members(uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
