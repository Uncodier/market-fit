-- One member, one document, read only. Nothing here grants a site capability.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, pg_temp;

-- Never install over a partial or legacy share implementation. The rollout
-- ledger records the hint and diagram bridge, NOT a release of safe writers.
DO $$ DECLARE writer regprocedure:='public.save_my_record_diagram(uuid,uuid,bigint,jsonb,jsonb,jsonb)'::regprocedure;
  legacy regprocedure:='public.save_record_diagram(uuid,bigint,jsonb,jsonb,jsonb)'::regprocedure;
  hint regprocedure:='public.record_can_edit(public.records)'::regprocedure;
BEGIN
  IF EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='set_record_member_access') THEN
    RAISE EXCEPTION 'Review the legacy record sharing installation';
  END IF;
  IF has_function_privilege('authenticated',writer,'EXECUTE') OR has_function_privilege('anon',writer,'EXECUTE')
    OR NOT has_function_privilege('service_role',writer,'EXECUTE') OR has_function_privilege('authenticated',legacy,'EXECUTE')
    OR has_function_privilege('anon',legacy,'EXECUTE') OR NOT has_function_privilege('authenticated',hint,'EXECUTE') THEN
    RAISE EXCEPTION 'Record sharing requires restricted diagram writes and intrinsic edit checks';
  END IF;
END $$;

CREATE SCHEMA record_access_private;
REVOKE ALL ON SCHEMA record_access_private FROM PUBLIC, anon, authenticated, service_role;
-- Per-workspace allowlist: deliberately empty. No client-callable switch;
-- removal stops preview reads and new grants without preventing revocation.
CREATE TABLE record_access_private.enabled_sites (
  site_id uuid PRIMARY KEY REFERENCES public.sites(id) ON DELETE CASCADE
);
ALTER TABLE record_access_private.enabled_sites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON record_access_private.enabled_sites FROM PUBLIC, anon, authenticated, service_role;

-- Binding is a stale-selection precondition, not a credential. Existing rows
-- start at their member ID without a backfill. Inserts and identity transitions
-- mint a fresh private incarnation, even on A -> B -> A or ID reuse.
CREATE TABLE record_access_private.member_bindings (
  member_id uuid PRIMARY KEY REFERENCES public.site_members(id) ON DELETE CASCADE,
  binding uuid NOT NULL DEFAULT gen_random_uuid()
);
ALTER TABLE record_access_private.member_bindings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON record_access_private.member_bindings FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE record_access_private.member_grants (
  record_id uuid NOT NULL, member_id uuid NOT NULL REFERENCES public.site_members(id) ON DELETE CASCADE,
  site_id uuid NOT NULL, user_id uuid NOT NULL, PRIMARY KEY (record_id, member_id),
  granted boolean NOT NULL, revision integer NOT NULL CHECK (revision > 0),
  FOREIGN KEY (record_id, site_id) REFERENCES public.records(id, site_id) ON DELETE CASCADE
);
CREATE INDEX member_grants_actor ON record_access_private.member_grants(user_id, site_id, record_id) WHERE granted;
CREATE INDEX member_grants_member ON record_access_private.member_grants(member_id);
ALTER TABLE record_access_private.member_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON record_access_private.member_grants FROM PUBLIC, anon, authenticated, service_role;

-- Eligibility is checked both at admission and at read time. Use the current
-- seat policy, not a cached role or a grant created for a previous account.
CREATE VIEW record_access_private.eligible_members AS
  SELECT m.id, m.site_id, m.user_id FROM public.site_members m JOIN public.sites s ON s.id=m.site_id AND s.archived_at IS NULL
  WHERE m.user_id IS NOT NULL AND m.status = 'active' AND m.role IN ('owner','admin','collaborator','marketing') AND m.license_suspended IS FALSE
    AND m.manually_disabled IS FALSE AND NOT ('records' = ANY(m.blocked_screens))
    AND public.site_member_has_access_seat(m.id) IS TRUE;
REVOKE ALL ON record_access_private.eligible_members FROM PUBLIC, anon, authenticated, service_role;

-- Location helpers evaluate auth.uid(), not arbitrary recipients. Do not
-- substitute the manager's location scope or impersonate a target. Require
-- affirmative effective access, one active identity, and no retained location
-- exclusion anywhere for that account, even for normally exempt managers.
-- Both the target-side admission and the preview read use this same boundary.
CREATE VIEW record_access_private.preview_recipients AS
  SELECT e.* FROM record_access_private.eligible_members e
  WHERE public.site_user_has_effective_access(e.site_id,e.user_id) IS TRUE
    AND NOT EXISTS (SELECT FROM public.site_members other WHERE other.site_id=e.site_id AND other.user_id=e.user_id
      AND other.status='active' AND other.id<>e.id)
    AND NOT EXISTS (SELECT FROM public.site_members m JOIN public.site_member_location_restrictions r
      ON (r.site_id,r.site_member_id)=(m.site_id,m.id) WHERE m.user_id=e.user_id);
REVOKE ALL ON record_access_private.preview_recipients FROM PUBLIC, anon, authenticated, service_role;

-- Don't let an accepted grant survive removal/reinvitation or a membership
-- changing user/site (even if it later changes back). Temporary screen/seat
-- restrictions instead suppress the grant until eligible again or revoked.
CREATE FUNCTION record_access_private.retire_grants() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    DELETE FROM record_access_private.member_grants WHERE member_id = OLD.id;
  END IF;
  INSERT INTO record_access_private.member_bindings(member_id) VALUES(NEW.id)
    ON CONFLICT (member_id) DO UPDATE SET binding=excluded.binding;
  RETURN NULL;
END $$;
CREATE TRIGGER bind_record_member AFTER INSERT ON public.site_members FOR EACH ROW
  EXECUTE FUNCTION record_access_private.retire_grants();
CREATE TRIGGER retire_record_member_grants AFTER UPDATE ON public.site_members FOR EACH ROW
  WHEN (OLD.id IS DISTINCT FROM NEW.id OR OLD.user_id IS DISTINCT FROM NEW.user_id OR OLD.site_id IS DISTINCT FROM NEW.site_id
    OR OLD.manually_disabled IS DISTINCT FROM NEW.manually_disabled OR (OLD.status = 'active' AND NEW.status IS DISTINCT FROM OLD.status))
  EXECUTE FUNCTION record_access_private.retire_grants();

CREATE ROLE record_preview_reader NOLOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS INHERIT;
GRANT authenticated TO record_preview_reader;
GRANT record_preview_reader TO CURRENT_USER;
GRANT USAGE,CREATE ON SCHEMA record_access_private TO record_preview_reader;

-- Private, fixed read function below is the ONLY way to act as this role.
-- Never consult a caller-settable GUC, header, token version or supplied actor.
CREATE FUNCTION record_access_private.my_reads() RETURNS TABLE(site_id uuid,record_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- This predicate is in a stored policy (schema USAGE is not granted to API roles).
  -- CASE at the call site also prevents evaluation for normal Records reads.
  RETURN QUERY SELECT g.site_id,g.record_id FROM record_access_private.member_grants g
    JOIN record_access_private.enabled_sites s ON s.site_id=g.site_id
    JOIN record_access_private.preview_recipients m ON (m.id,m.site_id,m.user_id)=(g.member_id,g.site_id,g.user_id)
    WHERE g.granted AND g.user_id=(SELECT auth.uid()) AND (SELECT auth.jwt()->>'is_anonymous') IS DISTINCT FROM 'true'
      AND (SELECT public.current_user_has_location_restrictions()) IS FALSE
      AND public.current_user_has_site_location_restrictions(g.site_id) IS FALSE
      AND public.user_can(g.site_id,'select') IS TRUE;
END $$;
REVOKE ALL ON FUNCTION record_access_private.my_reads() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION record_access_private.my_reads() TO authenticated;

-- Do not activate sharing on an unknown ownership/write baseline. Compare
-- deparsed expressions from the same table, independent of search_path and
-- PostgreSQL pretty-printer/cast differences. Only change the two SELECTs.
DO $$
DECLARE op text; expected text; old_using text; name text; mode text;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_class WHERE oid='public.records'::regclass AND relrowsecurity)
    OR NOT EXISTS (SELECT FROM pg_policy WHERE polrelid='public.records'::regclass
      AND polname='records_active_select' AND NOT polpermissive AND polcmd='r') THEN
    RAISE EXCEPTION 'Record sharing requires Records RLS and active-row enforcement';
  END IF;
  FOREACH op IN ARRAY ARRAY['insert','update','delete','select'] LOOP
    mode := CASE op WHEN 'insert' THEN 'a' WHEN 'update' THEN 'w' WHEN 'delete' THEN 'd' ELSE 'r' END;
    EXECUTE format('CREATE POLICY record_access_baseline ON public.records FOR SELECT USING
      (public.user_can(site_id,%L) IS TRUE AND public.record_row_access(site_id,created_by_user_id,relations))',op);
    SELECT pg_get_expr(polqual,polrelid) INTO STRICT expected FROM pg_policy
      WHERE polrelid='public.records'::regclass AND polname='record_access_baseline';
    DROP POLICY record_access_baseline ON public.records;
    FOREACH name IN ARRAY ARRAY['records_'||op,'records_ownership_'||op] LOOP
      SELECT pg_get_expr(polqual,polrelid) INTO STRICT old_using FROM pg_policy
        WHERE polrelid='public.records'::regclass AND polname=name AND polcmd::text=mode
          AND polroles=ARRAY['authenticated'::regrole::oid] AND polpermissive=(name='records_'||op)
          AND (op='insert' OR pg_get_expr(polqual,polrelid)=expected)
          AND (op NOT IN ('insert','update') OR pg_get_expr(polwithcheck,polrelid)=expected);
      IF op='select' THEN
        -- The role condition cannot become true for the Data API, existing
        -- actor-checked writers or the RLS-bound manager probe. The preview
        -- branch checks the exact grant set; all other restrictive RLS stays.
        EXECUTE format('ALTER POLICY %I ON public.records USING (CASE WHEN CURRENT_USER = %L THEN
          deleted_at IS NULL AND source_type IS NULL AND source_id IS NULL AND (site_id,id) IN
          (SELECT g.site_id,g.record_id FROM record_access_private.my_reads() g)
          ELSE (%s) END)',name,'record_preview_reader',old_using);
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- Only plain text previews. Rich text can itself contain a durable Storage or
-- signed URL. Withhold the whole field rather than trying to sanitize links.
-- No record JSON, file fields, diagram, asset, summary or embedding is read.
CREATE FUNCTION record_access_private.preview(p_site uuid, p_after uuid)
RETURNS TABLE(record_id uuid, title text, body text)
LANGUAGE sql STABLE SECURITY DEFINER SET row_security = on SET search_path = '' AS $$
  SELECT r.id,
    CASE WHEN r.title !~ '[[:alnum:]][.][[:alnum:]]' AND r.title ~ '^[[:alnum:][:space:].,!?’''"()-]+$' THEN left(r.title,200) END,
    CASE WHEN r.description !~ '[[:alnum:]][.][[:alnum:]]' AND r.description ~ '^[[:alnum:][:space:].,!?’''"()-]+$' THEN left(r.description,4000) END
  FROM public.records r
  WHERE r.site_id=p_site AND (SELECT pg_catalog.row_security_active('public.records'::regclass)) AND r.deleted_at IS NULL
    AND r.source_type IS NULL AND r.source_id IS NULL AND (p_after IS NULL OR r.id>p_after)
  ORDER BY r.id LIMIT 21;
$$;
ALTER FUNCTION record_access_private.preview(uuid,uuid) OWNER TO record_preview_reader;
REVOKE CREATE ON SCHEMA record_access_private FROM record_preview_reader;
REVOKE ALL ON FUNCTION record_access_private.preview(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
CREATE FUNCTION public.read_my_shared_records(p_site_id uuid, p_after uuid DEFAULT NULL)
RETURNS TABLE(record_id uuid, title text, body text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT * FROM record_access_private.preview(p_site_id,p_after);
$$;
REVOKE ALL ON FUNCTION public.read_my_shared_records(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.read_my_shared_records(uuid,uuid) TO authenticated;

-- The public RPCs need the private table, but MUST NOT use the table owner's
-- unrestricted Records visibility. This NOLOGIN non-owner inherits ordinary
-- authenticated grants/policies and owns only the fixed, private scope probe.
CREATE ROLE record_access_reader NOLOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS INHERIT;
GRANT authenticated TO record_access_reader;
GRANT record_access_reader TO CURRENT_USER;
GRANT USAGE, CREATE ON SCHEMA record_access_private TO record_access_reader;
CREATE FUNCTION record_access_private.manager_record(p_id uuid) RETURNS TABLE(site_id uuid,creator uuid,relations jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET row_security = on SET search_path = '' AS $$
  SELECT r.site_id,r.created_by_user_id,r.relations FROM public.records r
    WHERE r.id=p_id AND r.deleted_at IS NULL AND r.source_id IS NULL AND r.source_type IS NULL
      AND (SELECT pg_catalog.row_security_active('public.records'::regclass))
      AND (SELECT auth.uid()) IS NOT NULL AND (SELECT auth.jwt()->>'is_anonymous') IS DISTINCT FROM 'true'
      AND (SELECT public.current_user_has_location_restrictions()) IS FALSE
      AND public.current_user_has_site_location_restrictions(r.site_id) IS FALSE
      AND public.current_user_site_role(r.site_id) IN ('owner','admin')
      AND public.user_can(r.site_id,'select') IS TRUE AND public.user_can(r.site_id,'update') IS TRUE
      AND public.record_row_access(r.site_id,r.created_by_user_id,r.relations) IS TRUE;
$$;
ALTER FUNCTION record_access_private.manager_record(uuid) OWNER TO record_access_reader;
REVOKE CREATE ON SCHEMA record_access_private FROM record_access_reader;
REVOKE ALL ON FUNCTION record_access_private.manager_record(uuid),record_access_private.retire_grants()
  FROM PUBLIC, anon, authenticated, service_role;

-- Manager's role is effective, not merely the text in a submitted membership
-- row. Even an otherwise authorized admin cannot use a suspended/disabled or
-- blocked membership. A primary owner need not have a membership row at all.
CREATE FUNCTION record_access_private.manager(p_record_id uuid) RETURNS TABLE(site_id uuid,creator uuid,relations jsonb)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT target.site_id,target.creator,target.relations FROM record_access_private.manager_record(p_record_id) target
  JOIN public.sites s ON s.id=target.site_id AND s.archived_at IS NULL
  WHERE s.user_id=(SELECT auth.uid()) OR EXISTS (SELECT FROM record_access_private.eligible_members m
    WHERE m.site_id=s.id AND m.user_id=(SELECT auth.uid()));
$$;
REVOKE ALL ON FUNCTION record_access_private.manager(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.list_record_access_members(p_record_id uuid)
RETURNS TABLE(member_id uuid, binding uuid, display_name text, explicit_access boolean, inherited_access boolean, can_grant boolean, acl_revision integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE target record;
BEGIN
  IF p_record_id IS NULL THEN RAISE invalid_parameter_value USING MESSAGE='A record is required'; END IF;
  SELECT * INTO target FROM record_access_private.manager(p_record_id);
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Record access unavailable'; END IF;
  RETURN QUERY WITH roster AS (
    SELECT m.id,coalesce(b.binding,m.id) AS incarnation, enabled.site_id IS NOT NULL AND e.id IS NOT NULL AS can_add,
    nullif(btrim(m.name),'') AS label, coalesce(g.granted,false) AS direct, coalesce(g.revision,0) AS version,
    -- Intrinsic row predicate only, NOT a promise that other RLS allows a
    -- particular recipient. Never change claims or impersonate the recipient.
    e.id IS NOT NULL AND (NOT coalesce(m.restrict_to_assigned_only,false)
      OR target.creator IS NOT DISTINCT FROM m.user_id OR s.user_id=m.user_id
      OR EXISTS (SELECT FROM public.site_ownership o WHERE o.site_id=s.id AND o.user_id=m.user_id)
      OR EXISTS (SELECT FROM jsonb_each(CASE WHEN jsonb_typeof(target.relations)='object'
        THEN target.relations ELSE '{}'::jsonb END) link WHERE link.value=to_jsonb(m.user_id::text))) AS intrinsic
    FROM public.site_members m JOIN public.sites s ON s.id=m.site_id
    LEFT JOIN record_access_private.member_bindings b ON b.member_id=m.id
    LEFT JOIN record_access_private.enabled_sites enabled ON enabled.site_id=s.id
    LEFT JOIN record_access_private.preview_recipients e ON e.id=m.id
    LEFT JOIN record_access_private.member_grants g ON g.record_id=p_record_id AND
      (g.member_id,g.site_id,g.user_id)=(m.id,m.site_id,m.user_id)
    WHERE m.site_id=target.site_id AND ((enabled.site_id IS NOT NULL AND e.id IS NOT NULL) OR g.granted IS TRUE)
  ), labels AS (
    SELECT r.*, count(*) OVER (PARTITION BY lower(r.label)) AS duplicates,
      count(*) OVER (PARTITION BY right(r.id::text,8)) AS suffix_count FROM roster r
  ) SELECT l.id,l.incarnation, CASE WHEN l.label IS NULL OR l.duplicates>1 THEN coalesce(l.label,'Team member')||' ('||
      CASE WHEN l.suffix_count=1 THEN right(l.id::text,8) ELSE l.id::text END||')' ELSE l.label END,
    l.direct,l.intrinsic,l.can_add,l.version FROM labels l ORDER BY 3,l.id;
END $$;

CREATE FUNCTION public.set_record_member_access(p_record_id uuid,p_member_id uuid,p_binding uuid,p_expected_revision integer,p_granted boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE s uuid; target_user uuid;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Sharing decisions require READ COMMITTED' USING ERRCODE='55000';
  END IF;
  IF p_record_id IS NULL OR p_member_id IS NULL OR p_binding IS NULL OR p_granted IS NULL OR p_expected_revision IS NULL OR p_expected_revision < 0 THEN
    RAISE invalid_parameter_value USING MESSAGE='Record, current team member binding, revision and access choice are required';
  END IF;
  SELECT site_id INTO s FROM record_access_private.manager(p_record_id);
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Record access unavailable'; END IF;
  -- Re-read authorization after taking the relevant tuple locks. NOWAIT avoids
  -- inverting the existing Trash, ownership transfer and membership lock orders.
  PERFORM FROM public.records r WHERE r.id=p_record_id AND r.site_id=s AND r.deleted_at IS NULL
    AND r.source_id IS NULL AND r.source_type IS NULL FOR SHARE NOWAIT;
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Record access unavailable'; END IF;
  PERFORM FROM public.sites WHERE id=s AND archived_at IS NULL FOR SHARE NOWAIT;
  PERFORM FROM public.site_ownership WHERE site_id=s AND user_id=auth.uid() FOR SHARE NOWAIT;
  PERFORM FROM public.site_members WHERE site_id=s AND (user_id=auth.uid() OR id=p_member_id) ORDER BY id FOR UPDATE NOWAIT;
  IF NOT EXISTS (SELECT FROM record_access_private.manager(p_record_id) current_scope WHERE current_scope.site_id=s) THEN
    RAISE insufficient_privilege USING MESSAGE='Record access unavailable';
  END IF;
  SELECT m.user_id INTO target_user FROM public.site_members m LEFT JOIN record_access_private.member_bindings b ON b.member_id=m.id
    WHERE m.id=p_member_id AND m.site_id=s AND coalesce(b.binding,m.id)=p_binding AND m.user_id IS NOT NULL;
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Team member unavailable'; END IF;
  IF p_granted THEN
    -- The checked location writer locks its target membership. Stabilize
    -- existing same-account rows across workspaces before the global check.
    PERFORM FROM public.site_members WHERE user_id=target_user ORDER BY id FOR SHARE NOWAIT;
    PERFORM FROM record_access_private.enabled_sites e WHERE e.site_id=s FOR SHARE NOWAIT;
    IF NOT FOUND OR NOT EXISTS (SELECT FROM record_access_private.preview_recipients m WHERE (m.id,m.site_id,m.user_id)=(p_member_id,s,target_user)) THEN
      RAISE insufficient_privilege USING MESSAGE='Team member unavailable';
    END IF;
  END IF;
  -- An accepted revoke leaves a non-readable tombstone. Every successful
  -- decision, including a no-op, consumes that record/member revision. A
  -- delayed grant can never reuse a prior unshared state after revocation.
  IF p_expected_revision=0 THEN
    INSERT INTO record_access_private.member_grants(record_id,member_id,site_id,user_id,granted,revision)
      VALUES (p_record_id,p_member_id,s,target_user,p_granted,1) ON CONFLICT DO NOTHING;
  ELSE
    UPDATE record_access_private.member_grants g SET granted=p_granted,revision=g.revision+1
      WHERE (g.record_id,g.member_id,g.site_id,g.user_id,g.revision)=(p_record_id,p_member_id,s,target_user,p_expected_revision);
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sharing decision changed; reload the roster' USING ERRCODE='55000';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.list_record_access_members(uuid),public.set_record_member_access(uuid,uuid,uuid,integer,boolean)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_record_access_members(uuid),public.set_record_member_access(uuid,uuid,uuid,integer,boolean) TO authenticated;

-- Shared rollout uses soft Trash. A bulk purge allowlist needs a separate
-- review of the new grant cascade; do not rewrite or weaken its guards here.
DO $$ BEGIN
  IF to_regprocedure('records_lock_private.check_empty_dependencies()') IS NOT NULL
    OR to_regprocedure('public.empty_record_trash(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'Records bulk purge requires a separate compatibility review';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
