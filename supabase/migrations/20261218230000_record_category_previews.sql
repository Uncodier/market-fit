-- A category decision follows its current subtree. It grants only text previews;
-- it is not a document assignment, a category SELECT policy, or an editor ACL.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, pg_temp;

-- Extend the reviewed private role/policy bridge, not a legacy raw-row share.
DO $$ DECLARE op text; expected text;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid='record_access_private.my_reads()'::regprocedure
      AND prosecdef AND md5(prosrc)='a639509246a6834997ee46cc8d52d15f')
    OR NOT EXISTS (SELECT FROM pg_proc WHERE oid='record_access_private.preview(uuid,uuid)'::regprocedure
      AND proowner='record_preview_reader'::regrole AND prosecdef AND md5(prosrc)='4b820b79a3a92c8fc47bcff75831db49')
    OR NOT EXISTS (SELECT FROM pg_proc WHERE oid='record_access_private.retire_grants()'::regprocedure
      AND prosecdef AND md5(prosrc)='d02ceccd4d76a1d3c54a8d0fbfd638ae')
    OR 2<>(SELECT count(*) FROM pg_trigger WHERE tgrelid='public.site_members'::regclass AND tgenabled IN ('O','A')
      AND tgfoid='record_access_private.retire_grants()'::regprocedure
      AND ((tgname='bind_record_member' AND tgtype=5 AND tgqual IS NULL)
        OR (tgname='retire_record_member_grants' AND tgtype=17 AND tgqual IS NOT NULL)))
    OR NOT EXISTS (SELECT FROM pg_class WHERE oid='public.record_categories'::regclass AND relrowsecurity)
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('record_preview_reader','record_access_reader')
      AND (rolcanlogin OR rolbypassrls OR rolsuper))
    OR EXISTS (SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) a
      WHERE has_schema_privilege(a,'record_access_private','USAGE') OR pg_has_role(a,'record_preview_reader','MEMBER')
        OR pg_has_role(a,'record_access_reader','MEMBER'))
    OR EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN
      ('list_category_access_members','set_category_member_access','read_my_shared_categories')) THEN
    RAISE EXCEPTION 'Category previews require the reviewed private record preview installation and category RLS';
  END IF;
  -- The fixed reader returns all rows admitted by record RLS. A drifted
  -- restrictive policy could otherwise turn that into a site-wide preview.
  -- Compare the actual expression at installation; change no existing policy.
  CREATE POLICY category_preview_baseline ON public.records AS RESTRICTIVE FOR SELECT TO authenticated USING
    (CASE WHEN CURRENT_USER='record_preview_reader' THEN deleted_at IS NULL AND source_type IS NULL AND source_id IS NULL
      AND (site_id,id) IN (SELECT g.site_id,g.record_id FROM record_access_private.my_reads() g)
      ELSE (public.user_can(site_id,'select') IS TRUE AND public.record_row_access(site_id,created_by_user_id,relations)) END);
  SELECT pg_get_expr(polqual,polrelid) INTO STRICT expected FROM pg_policy
    WHERE polrelid='public.records'::regclass AND polname='category_preview_baseline';
  DROP POLICY category_preview_baseline ON public.records;
  FOREACH op IN ARRAY ARRAY['records_select','records_ownership_select'] LOOP
    IF NOT EXISTS (SELECT FROM pg_policy WHERE polrelid='public.records'::regclass AND polname=op AND polcmd='r'
      AND polpermissive=(op='records_select') AND polroles=ARRAY['authenticated'::regrole::oid]
      AND pg_get_expr(polqual,polrelid)=expected) THEN RAISE EXCEPTION 'Unexpected record preview policy'; END IF;
  END LOOP;
  IF to_regprocedure('records_lock_private.check_empty_dependencies()') IS NOT NULL
    OR to_regprocedure('public.empty_record_trash(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'Records bulk purge requires a separate compatibility review';
  END IF;
END $$;

CREATE TABLE record_access_private.category_grants (
  category_id uuid NOT NULL, member_id uuid NOT NULL REFERENCES public.site_members(id) ON DELETE CASCADE,
  site_id uuid NOT NULL, user_id uuid NOT NULL, granted boolean NOT NULL,
  revision integer NOT NULL CHECK (revision > 0), PRIMARY KEY (category_id,member_id),
  FOREIGN KEY (category_id,site_id) REFERENCES public.record_categories(id,site_id) ON DELETE CASCADE
);
CREATE INDEX category_grants_actor ON record_access_private.category_grants(user_id,site_id,category_id) WHERE granted;
CREATE INDEX category_grants_member ON record_access_private.category_grants(member_id);
ALTER TABLE record_access_private.category_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON record_access_private.category_grants FROM PUBLIC, anon, authenticated, service_role;

-- Incarnation and both kinds of grant retire in the same membership transaction.
-- The existing INSERT and identity/deactivation triggers already cover ABA.
CREATE OR REPLACE FUNCTION record_access_private.retire_grants() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    DELETE FROM record_access_private.category_grants WHERE member_id=OLD.id;
    DELETE FROM record_access_private.member_grants WHERE member_id=OLD.id;
  END IF;
  INSERT INTO record_access_private.member_bindings(member_id) VALUES(NEW.id)
    ON CONFLICT (member_id) DO UPDATE SET binding=excluded.binding;
  RETURN NULL;
END $$;

-- A common invoker view, not an owner-backed shortcut around category policies.
CREATE VIEW record_access_private.native_categories WITH (security_invoker=true) AS
  SELECT site_id,id,parent_category_id FROM public.record_categories WHERE deleted_at IS NULL AND system_key IS NULL;
REVOKE ALL ON record_access_private.native_categories FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON record_access_private.native_categories TO record_preview_reader, record_access_reader;

-- Only the private root decision lookup runs as ACL owner. Every tree edge
-- in the reader below is resolved with the actual recipient claims and RLS.
CREATE FUNCTION record_access_private.my_category_roots(p_site uuid) RETURNS TABLE(site_id uuid,category_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT g.site_id,g.category_id FROM record_access_private.category_grants g
    JOIN record_access_private.enabled_sites s ON s.site_id=g.site_id
    JOIN record_access_private.preview_recipients m ON (m.id,m.site_id,m.user_id)=(g.member_id,g.site_id,g.user_id)
    WHERE g.granted AND (p_site IS NULL OR g.site_id=p_site) AND g.user_id=(SELECT auth.uid())
      AND (SELECT auth.jwt()->>'is_anonymous') IS DISTINCT FROM 'true'
      AND (SELECT public.current_user_has_location_restrictions()) IS FALSE
      AND public.current_user_has_site_location_restrictions(g.site_id) IS FALSE AND public.user_can(g.site_id,'select') IS TRUE;
$$;
REVOKE ALL ON FUNCTION record_access_private.my_category_roots(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION record_access_private.my_category_roots(uuid) TO record_preview_reader;

GRANT CREATE ON SCHEMA record_access_private TO record_preview_reader, record_access_reader;
CREATE FUNCTION record_access_private.my_category_tree(p_site uuid) RETURNS TABLE(site_id uuid,category_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET row_security = on SET search_path = '' AS $$
  WITH RECURSIVE tree(site_id,id) AS (
    SELECT c.site_id,c.id FROM record_access_private.my_category_roots(p_site) g
    JOIN record_access_private.native_categories c ON (c.site_id,c.id)=(g.site_id,g.category_id)
    WHERE (SELECT pg_catalog.row_security_active('public.record_categories'::regclass))
    UNION
    SELECT c.site_id,c.id FROM tree t JOIN record_access_private.native_categories c
      ON (c.site_id,c.parent_category_id)=(t.site_id,t.id)
  ) SELECT t.site_id,t.id FROM tree t;
$$;
ALTER FUNCTION record_access_private.my_category_tree(uuid) OWNER TO record_preview_reader;
REVOKE ALL ON FUNCTION record_access_private.my_category_tree(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION record_access_private.category_preview(p_site uuid,p_after uuid)
RETURNS TABLE(category_id uuid,title text,body text)
LANGUAGE sql STABLE SECURITY DEFINER SET row_security = on SET search_path = '' AS $$
  SELECT c.id,
    CASE WHEN c.name !~ '[[:alnum:]][.][[:alnum:]]' AND c.name ~ '^[[:alnum:][:space:].,!?’''"()-]+$' THEN left(c.name,200) END,
    CASE WHEN c.content_markdown !~ '[[:alnum:]][.][[:alnum:]]' AND c.content_markdown ~ '^[[:alnum:][:space:].,!?’''"()-]+$' THEN left(c.content_markdown,4000) END
  FROM record_access_private.my_category_tree(p_site) t JOIN public.record_categories c ON (c.site_id,c.id)=(t.site_id,t.category_id)
  WHERE c.site_id=p_site AND (p_after IS NULL OR c.id>p_after) ORDER BY c.id LIMIT 21;
$$;
ALTER FUNCTION record_access_private.category_preview(uuid,uuid) OWNER TO record_preview_reader;
REVOKE ALL ON FUNCTION record_access_private.category_preview(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.read_my_shared_categories(p_site_id uuid,p_after uuid DEFAULT NULL)
RETURNS TABLE(category_id uuid,title text,body text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.category_id,p.title,p.body FROM record_access_private.category_preview(p_site_id,p_after) p;
$$;

-- Preserve the direct branch and the OID referenced by the two record policies.
CREATE OR REPLACE FUNCTION record_access_private.my_reads() RETURNS TABLE(site_id uuid,record_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- IDs only. Looking up IDs under record RLS here would recurse into this
  -- very policy. The outer fixed record preview still enforces every RLS
  -- policy and both native/active checks before projecting title/description.
  RETURN QUERY SELECT g.site_id,g.record_id FROM record_access_private.member_grants g
    JOIN record_access_private.enabled_sites s ON s.site_id=g.site_id
    JOIN record_access_private.preview_recipients m ON (m.id,m.site_id,m.user_id)=(g.member_id,g.site_id,g.user_id)
    WHERE g.granted AND g.user_id=(SELECT auth.uid()) AND (SELECT auth.jwt()->>'is_anonymous') IS DISTINCT FROM 'true'
      AND (SELECT public.current_user_has_location_restrictions()) IS FALSE
      AND public.current_user_has_site_location_restrictions(g.site_id) IS FALSE AND public.user_can(g.site_id,'select') IS TRUE
    UNION ALL SELECT r.site_id,r.id FROM record_access_private.my_category_tree(NULL) t JOIN public.records r
      ON (r.site_id,r.category_id)=(t.site_id,t.category_id)
      WHERE r.deleted_at IS NULL AND r.source_type IS NULL AND r.source_id IS NULL;
END $$;

-- These invoker walks deliberately work in two contexts. Admission compares
-- ALL active native rows with the intrinsically RLS-visible subset. No content
-- or inaccessible IDs are returned by the public probe. UNION terminates even
-- on a corrupt cycle; every step, including the anchor, checks site/lifecycle.
CREATE FUNCTION record_access_private.subtree_counts(p_site uuid,p_root uuid)
RETURNS TABLE(categories bigint,documents bigint) LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH RECURSIVE tree(id) AS (
    SELECT c.id FROM record_access_private.native_categories c WHERE (c.site_id,c.id)=(p_site,p_root)
    UNION
    SELECT c.id FROM tree t JOIN record_access_private.native_categories c ON c.parent_category_id=t.id WHERE c.site_id=p_site
  ) SELECT (SELECT count(*) FROM tree), (SELECT count(*) FROM tree t JOIN public.records r ON r.category_id=t.id
      WHERE r.site_id=p_site AND r.deleted_at IS NULL AND r.source_type IS NULL AND r.source_id IS NULL);
$$;
CREATE FUNCTION record_access_private.ancestors(p_site uuid,p_start uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH RECURSIVE path(id,parent_id) AS (
    SELECT c.id,c.parent_category_id FROM record_access_private.native_categories c WHERE (c.site_id,c.id)=(p_site,p_start)
    UNION
    SELECT c.id,c.parent_category_id FROM path p JOIN record_access_private.native_categories c ON c.id=p.parent_id WHERE c.site_id=p_site
  ) SELECT p.id FROM path p;
$$;
REVOKE ALL ON FUNCTION record_access_private.subtree_counts(uuid,uuid),record_access_private.ancestors(uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION record_access_private.subtree_counts(uuid,uuid),record_access_private.ancestors(uuid,uuid) TO record_access_reader;
CREATE FUNCTION record_access_private.manager_scope(p_root uuid)
RETURNS TABLE(site_id uuid,categories bigint,documents bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET row_security = on SET search_path = '' AS $$
  SELECT c.site_id,n.categories,n.documents FROM record_access_private.native_categories c
    CROSS JOIN LATERAL record_access_private.subtree_counts(c.site_id,c.id) n
    WHERE c.id=p_root AND (SELECT auth.uid()) IS NOT NULL AND (SELECT auth.jwt()->>'is_anonymous') IS DISTINCT FROM 'true'
      AND (SELECT pg_catalog.row_security_active('public.record_categories'::regclass))
      AND (SELECT pg_catalog.row_security_active('public.records'::regclass))
      AND (SELECT public.current_user_has_location_restrictions()) IS FALSE
      AND public.current_user_has_site_location_restrictions(c.site_id) IS FALSE
      AND public.current_user_site_role(c.site_id) IN ('owner','admin')
      AND public.user_can(c.site_id,'select') IS TRUE AND public.user_can(c.site_id,'update') IS TRUE
      -- Prove full intrinsic scope even for an EMPTY category with future rows.
      AND public.record_row_access(c.site_id,NULL,'{}'::jsonb) IS TRUE;
$$;
ALTER FUNCTION record_access_private.manager_scope(uuid) OWNER TO record_access_reader;
CREATE FUNCTION record_access_private.manager_ancestors(p_site uuid,p_start uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET row_security = on SET search_path = '' AS $$
  SELECT a FROM record_access_private.ancestors(p_site,p_start) a;
$$;
ALTER FUNCTION record_access_private.manager_ancestors(uuid,uuid) OWNER TO record_access_reader;
REVOKE CREATE ON SCHEMA record_access_private FROM record_access_reader, record_preview_reader;
REVOKE ALL ON FUNCTION record_access_private.manager_scope(uuid),record_access_private.manager_ancestors(uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION record_access_private.category_manager(p_root uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT s.id FROM record_access_private.manager_scope(p_root) v JOIN public.sites s ON s.id=v.site_id AND s.archived_at IS NULL
    CROSS JOIN LATERAL record_access_private.subtree_counts(s.id,p_root) total
    WHERE (v.categories,v.documents)=(total.categories,total.documents) AND total.categories>0
      AND NOT EXISTS (SELECT FROM public.site_members m WHERE m.site_id=s.id AND m.user_id=(SELECT auth.uid())
        AND m.status='active' AND m.restrict_to_assigned_only IS DISTINCT FROM false)
      AND (s.user_id=(SELECT auth.uid()) OR EXISTS (SELECT FROM record_access_private.preview_recipients m
        WHERE m.site_id=s.id AND m.user_id=(SELECT auth.uid())));
$$;
REVOKE ALL ON FUNCTION record_access_private.category_manager(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.list_category_access_members(p_category_id uuid)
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
      coalesce(g.granted,false) AS direct, enabled.site_id IS NOT NULL AND e.id IS NOT NULL AS eligible,
      EXISTS (SELECT FROM record_access_private.category_grants parent JOIN parents p ON p.a=parent.category_id
        WHERE parent.granted AND (parent.site_id,parent.member_id,parent.user_id)=(m.site_id,m.id,m.user_id)) AS covered
    FROM public.site_members m LEFT JOIN record_access_private.member_bindings b ON b.member_id=m.id
    LEFT JOIN record_access_private.enabled_sites enabled ON enabled.site_id=m.site_id
    LEFT JOIN record_access_private.preview_recipients e ON e.id=m.id
    LEFT JOIN record_access_private.category_grants g ON g.category_id=p_category_id AND (g.member_id,g.site_id,g.user_id)=(m.id,m.site_id,m.user_id)
    WHERE m.site_id=s AND ((enabled.site_id IS NOT NULL AND e.id IS NOT NULL) OR g.granted IS TRUE)
  ), labels AS (
    SELECT r.*,count(*) OVER (PARTITION BY lower(r.label)) AS duplicates,count(*) OVER (PARTITION BY right(r.id::text,8)) AS suffix_count FROM roster r
  ) SELECT l.id,l.incarnation,l.version,CASE WHEN l.label IS NULL OR l.duplicates>1 THEN coalesce(l.label,'Team member')||' ('||
      CASE WHEN l.suffix_count=1 THEN right(l.id::text,8) ELSE l.id::text END||')' ELSE l.label END,
    l.direct,l.eligible AND l.covered,l.eligible FROM labels l ORDER BY 4,l.id;
END $$;

-- Serialize decisions with native category/record writes and Trash. NOWAIT
-- avoids a tuple/site-fence inversion. Check membership/role again after
-- locking; location writers lock their member and ownership transfers the site.
CREATE FUNCTION record_access_private.lock_share_site(p_site uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Sharing decisions require READ COMMITTED' USING ERRCODE='55000';
  END IF;
  IF NOT pg_try_advisory_xact_lock(hashtextextended('records-trash:'||p_site::text,0)) THEN
    RAISE EXCEPTION 'Category tree is busy' USING ERRCODE='40001';
  END IF;
END $$;
CREATE FUNCTION record_access_private.lock_share_members(p_site uuid,p_target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  PERFORM FROM public.sites WHERE id=p_site AND archived_at IS NULL FOR SHARE NOWAIT;
  PERFORM FROM public.site_ownership WHERE site_id=p_site AND user_id=auth.uid() FOR SHARE NOWAIT;
  PERFORM FROM public.site_members WHERE user_id=auth.uid() OR (site_id=p_site AND id=p_target) ORDER BY id FOR UPDATE NOWAIT;
END $$;
REVOKE ALL ON FUNCTION record_access_private.lock_share_site(uuid),record_access_private.lock_share_members(uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.set_category_member_access(p_category_id uuid,p_member_id uuid,p_binding uuid,p_expected_revision integer,p_granted boolean)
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
    PERFORM FROM record_access_private.enabled_sites e WHERE e.site_id=s FOR SHARE NOWAIT;
    IF NOT FOUND OR NOT EXISTS (SELECT FROM record_access_private.preview_recipients m WHERE (m.id,m.site_id,m.user_id)=(p_member_id,s,target_user)) THEN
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

-- Moving an EXISTING branch can disclose documents the mover could never
-- share directly. Cover direct UPDATE as well as the reparent RPC. Do not
-- copy/propagate grants or require admin status to create new categories.
CREATE FUNCTION record_access_private.guard_category_share_move() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.parent_category_id IS NULL OR NEW.deleted_at IS NOT NULL OR NEW.system_key IS NOT NULL THEN RETURN NEW; END IF;
  PERFORM record_access_private.lock_share_site(NEW.site_id);
  IF NOT EXISTS (SELECT FROM record_access_private.category_grants g WHERE g.site_id=NEW.site_id AND g.granted) THEN RETURN NEW; END IF;
  -- A move below the previous parent only adds constraints to the old path,
  -- unless a new grant lies on the newly attached portion of the path.
  -- A direct grant on the moved branch likewise already covers that member.
  -- Otherwise a different path could remove an RLS-hidden intermediate
  -- category, even with the same grantee at a common ancestor. Don't assume
  -- other actors see the same categories. Dormant decisions count here too.
  IF NOT EXISTS (
    WITH RECURSIVE path(id,parent_id,on_new_path) AS (
      SELECT c.id,c.parent_category_id,c.id IS DISTINCT FROM OLD.parent_category_id FROM record_access_private.native_categories c
        WHERE (c.site_id,c.id)=(NEW.site_id,NEW.parent_category_id)
      UNION
      SELECT c.id,c.parent_category_id,p.on_new_path AND c.id IS DISTINCT FROM OLD.parent_category_id
        FROM path p JOIN record_access_private.native_categories c ON c.id=p.parent_id AND c.site_id=NEW.site_id
    ) SELECT FROM record_access_private.category_grants g JOIN path d ON d.id=g.category_id
      WHERE d.on_new_path AND g.site_id=NEW.site_id AND g.granted
        AND NOT EXISTS (SELECT FROM record_access_private.category_grants prior WHERE prior.granted
          AND (prior.category_id,prior.member_id,prior.site_id,prior.user_id)=(NEW.id,g.member_id,g.site_id,g.user_id))
  ) THEN RETURN NEW; END IF;
  PERFORM record_access_private.lock_share_members(NEW.site_id,NULL);
  IF NOT EXISTS (SELECT FROM record_access_private.category_manager(NEW.id) scope WHERE scope=NEW.site_id)
    OR NOT EXISTS (SELECT FROM record_access_private.category_manager(NEW.parent_category_id) scope WHERE scope=NEW.site_id) THEN
    RAISE insufficient_privilege USING MESSAGE='A manager with full category access is required for this move';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION record_access_private.guard_category_share_move() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER protect_category_share_move BEFORE UPDATE OF parent_category_id ON public.record_categories
  FOR EACH ROW WHEN (OLD.parent_category_id IS DISTINCT FROM NEW.parent_category_id)
  EXECUTE FUNCTION record_access_private.guard_category_share_move();

REVOKE ALL ON FUNCTION public.read_my_shared_categories(uuid,uuid),public.list_category_access_members(uuid),
  public.set_category_member_access(uuid,uuid,uuid,integer,boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.read_my_shared_categories(uuid,uuid),public.list_category_access_members(uuid),
  public.set_category_member_access(uuid,uuid,uuid,integer,boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
