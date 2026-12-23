-- Sharing is available in every active workspace. This changes no membership,
-- RLS policy, preview projection, grant, revision or function privilege.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Refuse to overwrite unreviewed authorization changes or silently reactivate
-- grants that were dormant under the previous per-site rollout mechanism.
LOCK TABLE record_access_private.enabled_sites IN SHARE MODE;
DO $check$
BEGIN
  IF EXISTS (
    SELECT FROM (VALUES
      ('record_access_private.my_reads()'::regprocedure, '8810b6ad90f2a8582af6179e66633c9f'),
      ('public.list_record_access_members(uuid)'::regprocedure, 'edfc24b9d4c36b23badf66149f32edc3'),
      ('public.set_record_member_access(uuid,uuid,uuid,integer,boolean)'::regprocedure, 'c56f1290f4d51c40cd6b63018ce18a8c'),
      ('record_access_private.my_category_roots(uuid)'::regprocedure, '8a9b45ca69cb635e404eeff5a14cc42b'),
      ('public.list_category_access_members(uuid)'::regprocedure, '678ce874e68e58b93723300f16457217'),
      ('public.set_category_member_access(uuid,uuid,uuid,integer,boolean)'::regprocedure, '93ff8d8458841e1136b84f3a91e045c8')
    ) AS reviewed(id,source_hash)
    JOIN pg_catalog.pg_proc p ON p.oid=reviewed.id
    WHERE md5(p.prosrc)<>reviewed.source_hash OR NOT p.prosecdef
  ) THEN
    RAISE EXCEPTION 'Unexpected Records sharing function; review the installed preview baseline';
  END IF;
  IF EXISTS (
    SELECT FROM (
      SELECT site_id FROM record_access_private.member_grants WHERE granted
      UNION ALL SELECT site_id FROM record_access_private.category_grants WHERE granted
    ) g WHERE NOT EXISTS (SELECT FROM record_access_private.enabled_sites s WHERE s.site_id=g.site_id)
  ) THEN
    RAISE EXCEPTION 'Review dormant Records grants before making sharing available everywhere';
  END IF;
END $check$;

CREATE OR REPLACE FUNCTION record_access_private.my_reads() RETURNS TABLE(site_id uuid,record_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- IDs only. Looking up IDs under record RLS here would recurse into this
  -- very policy. The outer fixed record preview still enforces every RLS
  -- policy and both native/active checks before projecting title/description.
  RETURN QUERY SELECT g.site_id,g.record_id FROM record_access_private.member_grants g
    JOIN record_access_private.preview_recipients m ON (m.id,m.site_id,m.user_id)=(g.member_id,g.site_id,g.user_id)
    WHERE g.granted AND g.user_id=(SELECT auth.uid()) AND (SELECT auth.jwt()->>'is_anonymous') IS DISTINCT FROM 'true'
      AND (SELECT public.current_user_has_location_restrictions()) IS FALSE
      AND public.current_user_has_site_location_restrictions(g.site_id) IS FALSE AND public.user_can(g.site_id,'select') IS TRUE
    UNION ALL SELECT r.site_id,r.id FROM record_access_private.my_category_tree(NULL) t JOIN public.records r
      ON (r.site_id,r.category_id)=(t.site_id,t.category_id)
      WHERE r.deleted_at IS NULL AND r.source_type IS NULL AND r.source_id IS NULL;
END $$;

CREATE OR REPLACE FUNCTION public.list_record_access_members(p_record_id uuid)
RETURNS TABLE(member_id uuid, binding uuid, display_name text, explicit_access boolean, inherited_access boolean, can_grant boolean, acl_revision integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE target record;
BEGIN
  IF p_record_id IS NULL THEN RAISE invalid_parameter_value USING MESSAGE='A record is required'; END IF;
  SELECT * INTO target FROM record_access_private.manager(p_record_id);
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Record access unavailable'; END IF;
  RETURN QUERY WITH roster AS (
    SELECT m.id,coalesce(b.binding,m.id) AS incarnation, e.id IS NOT NULL AS can_add,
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
    LEFT JOIN record_access_private.preview_recipients e ON e.id=m.id
    LEFT JOIN record_access_private.member_grants g ON g.record_id=p_record_id AND
      (g.member_id,g.site_id,g.user_id)=(m.id,m.site_id,m.user_id)
    WHERE m.site_id=target.site_id AND (e.id IS NOT NULL OR g.granted IS TRUE)
  ), labels AS (
    SELECT r.*, count(*) OVER (PARTITION BY lower(r.label)) AS duplicates,
      count(*) OVER (PARTITION BY right(r.id::text,8)) AS suffix_count FROM roster r
  ) SELECT l.id,l.incarnation, CASE WHEN l.label IS NULL OR l.duplicates>1 THEN coalesce(l.label,'Team member')||' ('||
      CASE WHEN l.suffix_count=1 THEN right(l.id::text,8) ELSE l.id::text END||')' ELSE l.label END,
    l.direct,l.intrinsic,l.can_add,l.version FROM labels l ORDER BY 3,l.id;
END $$;

CREATE OR REPLACE FUNCTION public.set_record_member_access(p_record_id uuid,p_member_id uuid,p_binding uuid,p_expected_revision integer,p_granted boolean) RETURNS void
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
    IF NOT EXISTS (SELECT FROM record_access_private.preview_recipients m WHERE (m.id,m.site_id,m.user_id)=(p_member_id,s,target_user)) THEN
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

CREATE OR REPLACE FUNCTION record_access_private.my_category_roots(p_site uuid) RETURNS TABLE(site_id uuid,category_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT g.site_id,g.category_id FROM record_access_private.category_grants g
    JOIN record_access_private.preview_recipients m ON (m.id,m.site_id,m.user_id)=(g.member_id,g.site_id,g.user_id)
    WHERE g.granted AND (p_site IS NULL OR g.site_id=p_site) AND g.user_id=(SELECT auth.uid())
      AND (SELECT auth.jwt()->>'is_anonymous') IS DISTINCT FROM 'true'
      AND (SELECT public.current_user_has_location_restrictions()) IS FALSE
      AND public.current_user_has_site_location_restrictions(g.site_id) IS FALSE AND public.user_can(g.site_id,'select') IS TRUE;
$$;

CREATE OR REPLACE FUNCTION public.list_category_access_members(p_category_id uuid)
RETURNS TABLE(member_id uuid,binding uuid,acl_revision integer,display_name text,explicit_access boolean,inherited_access boolean,can_grant boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE s uuid;
BEGIN
  IF p_category_id IS NULL THEN RAISE invalid_parameter_value USING MESSAGE='A category is required'; END IF;
  SELECT scope INTO s FROM record_access_private.category_manager(p_category_id) scope;
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Category access unavailable'; END IF;
  RETURN QUERY WITH parents AS MATERIALIZED (
    SELECT a FROM record_access_private.manager_ancestors(s,p_category_id) a WHERE a<>p_category_id
  ), roster AS (
    SELECT m.id,coalesce(b.binding,m.id) AS incarnation, coalesce(g.revision,0) AS version, nullif(btrim(m.name),'') AS label,
      coalesce(g.granted,false) AS direct, e.id IS NOT NULL AS eligible,
      EXISTS (SELECT FROM record_access_private.category_grants parent JOIN parents p ON p.a=parent.category_id
        WHERE parent.granted AND (parent.site_id,parent.member_id,parent.user_id)=(m.site_id,m.id,m.user_id)) AS covered
    FROM public.site_members m LEFT JOIN record_access_private.member_bindings b ON b.member_id=m.id
    LEFT JOIN record_access_private.preview_recipients e ON e.id=m.id
    LEFT JOIN record_access_private.category_grants g ON g.category_id=p_category_id AND (g.member_id,g.site_id,g.user_id)=(m.id,m.site_id,m.user_id)
    WHERE m.site_id=s AND (e.id IS NOT NULL OR g.granted IS TRUE)
  ), labels AS (
    SELECT r.*,count(*) OVER (PARTITION BY lower(r.label)) AS duplicates,count(*) OVER (PARTITION BY right(r.id::text,8)) AS suffix_count FROM roster r
  ) SELECT l.id,l.incarnation,l.version,CASE WHEN l.label IS NULL OR l.duplicates>1 THEN coalesce(l.label,'Team member')||' ('||
      CASE WHEN l.suffix_count=1 THEN right(l.id::text,8) ELSE l.id::text END||')' ELSE l.label END,
    l.direct,l.eligible AND l.covered,l.eligible FROM labels l ORDER BY 4,l.id;
END $$;

CREATE OR REPLACE FUNCTION public.set_category_member_access(p_category_id uuid,p_member_id uuid,p_binding uuid,p_expected_revision integer,p_granted boolean)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE s uuid; target_user uuid;
BEGIN
  IF p_category_id IS NULL OR p_member_id IS NULL OR p_binding IS NULL OR p_granted IS NULL OR p_expected_revision IS NULL OR p_expected_revision<0 THEN
    RAISE invalid_parameter_value USING MESSAGE='Category, current team member binding, revision and access choice are required';
  END IF;
  SELECT scope INTO s FROM record_access_private.category_manager(p_category_id) scope;
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Category access unavailable'; END IF;
  PERFORM record_access_private.lock_share_site(s);
  PERFORM FROM public.record_categories c WHERE (c.site_id,c.id)=(s,p_category_id) AND c.deleted_at IS NULL AND c.system_key IS NULL FOR SHARE NOWAIT;
  PERFORM record_access_private.lock_share_members(s,p_member_id);
  IF NOT EXISTS (SELECT FROM record_access_private.category_manager(p_category_id) scope WHERE scope=s) THEN
    RAISE insufficient_privilege USING MESSAGE='Category access unavailable';
  END IF;
  SELECT m.user_id INTO target_user FROM public.site_members m LEFT JOIN record_access_private.member_bindings b ON b.member_id=m.id
    WHERE (m.id,m.site_id)=(p_member_id,s) AND m.user_id IS NOT NULL AND coalesce(b.binding,m.id)=p_binding;
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='Team member unavailable'; END IF;
  IF p_granted THEN
    PERFORM FROM public.site_members WHERE user_id=target_user ORDER BY id FOR SHARE NOWAIT;
    IF NOT EXISTS (SELECT FROM record_access_private.preview_recipients m WHERE (m.id,m.site_id,m.user_id)=(p_member_id,s,target_user)) THEN
      RAISE insufficient_privilege USING MESSAGE='Team member unavailable';
    END IF;
  END IF;
  -- Every success consumes its revision, even revoke(false) at revision zero.
  -- A tombstone is never a deny that overrides a direct or overlapping grant.
  IF p_expected_revision=0 THEN
    INSERT INTO record_access_private.category_grants(category_id,member_id,site_id,user_id,granted,revision)
      VALUES (p_category_id,p_member_id,s,target_user,p_granted,1) ON CONFLICT DO NOTHING;
  ELSE
    UPDATE record_access_private.category_grants g SET granted=p_granted,revision=g.revision+1
      WHERE (g.category_id,g.member_id,g.site_id,g.user_id,g.revision)=(p_category_id,p_member_id,s,target_user,p_expected_revision);
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sharing decision changed; reload the roster' USING ERRCODE='55000'; END IF;
END $$;

COMMIT;
