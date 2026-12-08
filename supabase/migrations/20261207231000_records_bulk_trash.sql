BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, pg_temp;

-- Fail at install time, not on the first destructive request, if this target
-- lacks the newer ownership/locking migrations. No fallback to older guards.
DO $$ BEGIN
  PERFORM 'records_lock_private.fence(uuid,boolean,boolean)'::regprocedure,
    'public.record_row_access(uuid,uuid,jsonb)'::regprocedure,
    'public.assert_record_trash_admin(uuid,text)'::regprocedure;
END $$;

-- The original table ACLs included TRUNCATE (which ignores RLS and row
-- triggers) and TRIGGER. Neither is an application write privilege.
REVOKE TRUNCATE, TRIGGER ON public.records, public.record_categories, public.record_diagrams,
  public.record_diagram_nodes, public.record_diagram_edges, public.record_embedding_jobs
  FROM PUBLIC, anon, authenticated;

-- Empty needs a physical DELETE, but must not turn ordinary DELETE (including
-- one called by an unrelated definer RPC) into a purge. Only this RPC can issue
-- a ticket. It is never committed, nor is its authority stored in a caller GUC.
CREATE TABLE records_lock_private.empty_ticket (xid xid8 PRIMARY KEY, site_id uuid NOT NULL);
REVOKE ALL ON records_lock_private.empty_ticket FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION records_lock_private.empty_in_progress(p_site_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT FROM records_lock_private.empty_ticket
    WHERE xid = pg_current_xact_id_if_assigned() AND site_id = p_site_id);
$$;
REVOKE ALL ON FUNCTION records_lock_private.empty_in_progress(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION records_lock_private.empty_in_progress(uuid) TO authenticated, service_role;

-- Keep the installed, concurrency-corrected trigger functions intact. Only
-- skip the DELETE conversion/denial for already-trashed rows under this ticket.
CREATE OR REPLACE TRIGGER record_delete_to_trash BEFORE DELETE ON public.records
  FOR EACH ROW WHEN (OLD.deleted_at IS NULL OR NOT records_lock_private.empty_in_progress(OLD.site_id))
  EXECUTE FUNCTION public.convert_record_delete_to_trash();
CREATE OR REPLACE TRIGGER category_trash_write_guard BEFORE INSERT OR UPDATE ON public.record_categories
  FOR EACH ROW EXECUTE FUNCTION public.guard_record_trash_writes();
CREATE TRIGGER category_trash_delete_guard BEFORE DELETE ON public.record_categories
  FOR EACH ROW WHEN (OLD.deleted_at IS NULL OR NOT records_lock_private.empty_in_progress(OLD.site_id))
  EXECUTE FUNCTION public.guard_record_trash_writes();

CREATE FUNCTION records_lock_private.assert_bulk_admin(p_site_id uuid, p_action text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM public.assert_record_trash_admin(p_site_id, p_action);
  -- Site-wide operation: an assignment-restricted admin cannot administer
  -- unassigned records under the newer creator/ownership RLS contract.
  IF public.record_row_access(p_site_id, NULL, '{}'::jsonb) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Records trash access denied' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION records_lock_private.assert_bulk_admin(uuid,text) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.restore_all_record_trash(p_site_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE n bigint; cats bigint := 0; recs bigint;
BEGIN
  PERFORM records_lock_private.assert_bulk_admin(p_site_id, 'update');
  PERFORM records_lock_private.fence(p_site_id, true, true);
  PERFORM records_lock_private.assert_bulk_admin(p_site_id, 'update');

  -- A child may have been trashed in a different batch from its parent.
  -- Restore only from active same-site parents, never rely on UPDATE row order.
  LOOP
    UPDATE public.record_categories c SET deleted_at=NULL, deletion_batch_id=NULL, deletion_root_category_id=NULL
      WHERE c.site_id=p_site_id AND c.deleted_at IS NOT NULL AND (c.parent_category_id IS NULL OR EXISTS
        (SELECT FROM public.record_categories p WHERE p.id=c.parent_category_id AND p.site_id=p_site_id AND p.deleted_at IS NULL));
    GET DIAGNOSTICS n = ROW_COUNT;
    EXIT WHEN n=0;
    cats := cats+n;
  END LOOP;
  IF EXISTS (SELECT FROM public.record_categories WHERE site_id=p_site_id AND deleted_at IS NOT NULL)
    OR EXISTS (SELECT FROM public.records r WHERE r.site_id=p_site_id AND r.deleted_at IS NOT NULL AND NOT EXISTS
      (SELECT FROM public.record_categories c WHERE c.id=r.category_id AND c.site_id=p_site_id AND c.deleted_at IS NULL)) THEN
    RAISE EXCEPTION 'Cannot restore Trash without an active same-site parent' USING ERRCODE = '23514';
  END IF;
  UPDATE public.records SET deleted_at=NULL, deletion_batch_id=NULL, deletion_root_category_id=NULL
    WHERE site_id=p_site_id AND deleted_at IS NOT NULL;
  GET DIAGNOSTICS recs = ROW_COUNT;
  IF EXISTS (SELECT FROM public.records WHERE site_id=p_site_id AND deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Restore did not recover all selected items' USING ERRCODE='23514';
  END IF;
  RETURN jsonb_build_object('site_id', p_site_id, 'affected_categories', cats, 'affected_records', recs);
END;
$$;

-- Check the actual incoming FK graph (including second-order diagram cascades).
-- Fail closed on a new CASCADE/SET NULL/SET DEFAULT, unvalidated constraints,
-- or a missing tenant-aware key. Ordinary NO ACTION/RESTRICT can only veto.
CREATE FUNCTION records_lock_private.check_empty_dependencies() RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- Do not execute an unaudited DELETE hook with the definer's privileges.
  IF EXISTS (SELECT FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgtype::int & 8 <> 0
    AND t.tgrelid IN ('public.records'::regclass, 'public.record_categories'::regclass, 'public.record_diagrams'::regclass,
      'public.record_diagram_nodes'::regclass, 'public.record_diagram_edges'::regclass, 'public.record_embedding_jobs'::regclass)
    AND (t.tgrelid,t.tgname,t.tgfoid) NOT IN (VALUES
      ('public.records'::regclass,'record_delete_to_trash','public.convert_record_delete_to_trash()'::regprocedure),
      ('public.record_categories','category_trash_delete_guard','public.guard_record_trash_writes()'),
      ('public.record_diagrams','record_diagram_trash_guard','public.guard_trashed_record_diagram_write()'),
      ('public.record_diagram_nodes','record_diagram_node_trash_guard','public.guard_trashed_record_diagram_write()'),
      ('public.record_diagram_edges','record_diagram_edge_trash_guard','public.guard_trashed_record_diagram_write()')))
  THEN
    RAISE EXCEPTION 'Empty Trash requires review of Records delete triggers' USING ERRCODE='23514';
  END IF;
  IF EXISTS (
    WITH expected(child, definition) AS (VALUES
      ('public.records'::regclass, 'FOREIGN KEY (category_id, site_id) REFERENCES public.record_categories(id, site_id) ON DELETE CASCADE'),
      ('public.record_categories', 'FOREIGN KEY (parent_category_id) REFERENCES public.record_categories(id) ON DELETE SET NULL'),
      ('public.record_categories', 'FOREIGN KEY (parent_category_id, site_id) REFERENCES public.record_categories(id, site_id)'),
      ('public.record_embedding_jobs', 'FOREIGN KEY (record_id) REFERENCES public.records(id) ON DELETE CASCADE'),
      ('public.record_embedding_jobs', 'FOREIGN KEY (record_id, site_id) REFERENCES public.records(id, site_id) ON UPDATE CASCADE ON DELETE CASCADE'),
      ('public.record_diagrams', 'FOREIGN KEY (record_id) REFERENCES public.records(id) ON DELETE CASCADE'),
      ('public.record_diagrams', 'FOREIGN KEY (record_id, site_id) REFERENCES public.records(id, site_id) ON UPDATE CASCADE ON DELETE CASCADE'),
      ('public.record_diagram_nodes', 'FOREIGN KEY (record_id, site_id) REFERENCES public.record_diagrams(record_id, site_id) ON UPDATE CASCADE ON DELETE CASCADE'),
      ('public.record_diagram_edges', 'FOREIGN KEY (record_id, site_id) REFERENCES public.record_diagrams(record_id, site_id) ON UPDATE CASCADE ON DELETE CASCADE'),
      ('public.record_diagram_edges', 'FOREIGN KEY (record_id, source_node_id) REFERENCES public.record_diagram_nodes(record_id, id) ON DELETE CASCADE'),
      ('public.record_diagram_edges', 'FOREIGN KEY (record_id, target_node_id) REFERENCES public.record_diagram_nodes(record_id, id) ON DELETE CASCADE')
    ), actual AS (
      SELECT conrelid AS child, pg_get_constraintdef(oid) AS definition, confdeltype AS action
      FROM pg_constraint WHERE contype='f' AND confrelid IN (SELECT child FROM expected)
    ) SELECT FROM expected e FULL JOIN actual a USING (child, definition)
      WHERE a.child IS NULL OR (e.child IS NULL AND a.action IN ('c','n','d'))
  ) THEN
    RAISE EXCEPTION 'Empty Trash requires review of Records foreign keys' USING ERRCODE='23514';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION records_lock_private.check_empty_dependencies() FROM PUBLIC, anon, authenticated, service_role;
SELECT records_lock_private.check_empty_dependencies();

CREATE FUNCTION public.empty_record_trash(p_site_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE cats bigint; recs bigint;
BEGIN
  PERFORM records_lock_private.assert_bulk_admin(p_site_id, 'delete');
  PERFORM records_lock_private.fence(p_site_id, true, true);
  PERFORM records_lock_private.assert_bulk_admin(p_site_id, 'delete');

  -- Prevent concurrent FK DDL from changing the inspected graph. Compatible
  -- with normal row writers in other sites. Row locks also serialize FK checks
  -- from children outside this site's advisory fence (e.g. legacy NULL site).
  LOCK TABLE public.record_categories, public.records, public.record_diagrams, public.record_diagram_nodes,
    public.record_diagram_edges, public.record_embedding_jobs IN ROW EXCLUSIVE MODE;
  PERFORM records_lock_private.check_empty_dependencies();
  PERFORM FROM public.record_categories WHERE site_id=p_site_id AND deleted_at IS NOT NULL ORDER BY id FOR UPDATE;
  PERFORM FROM public.records WHERE site_id=p_site_id AND deleted_at IS NOT NULL ORDER BY id FOR UPDATE;

  IF EXISTS (SELECT FROM public.record_categories p JOIN public.record_categories c ON c.parent_category_id=p.id
    WHERE p.site_id=p_site_id AND p.deleted_at IS NOT NULL AND (c.deleted_at IS NULL OR c.site_id IS DISTINCT FROM p_site_id))
    OR EXISTS (SELECT FROM public.record_categories c JOIN public.records r ON r.category_id=c.id
      WHERE c.site_id=p_site_id AND c.deleted_at IS NOT NULL AND (r.deleted_at IS NULL OR r.site_id IS DISTINCT FROM p_site_id)) THEN
    RAISE EXCEPTION 'Cannot empty Trash with a live or foreign dependent' USING ERRCODE='23514';
  END IF;
  -- Some cascades use record_id alone, not the composite tenant key. Do not
  -- destroy a mismatched job/header (or its graph) even on a damaged baseline.
  IF EXISTS (
    SELECT FROM public.records r WHERE r.site_id=p_site_id AND r.deleted_at IS NOT NULL AND (
      EXISTS (SELECT FROM public.record_embedding_jobs j WHERE j.record_id=r.id AND j.site_id IS DISTINCT FROM p_site_id)
      OR EXISTS (SELECT FROM public.record_diagrams d WHERE d.record_id=r.id AND d.site_id IS DISTINCT FROM p_site_id)
      OR EXISTS (SELECT FROM public.record_diagram_nodes n WHERE n.record_id=r.id AND n.site_id IS DISTINCT FROM p_site_id)
      OR EXISTS (SELECT FROM public.record_diagram_edges e WHERE e.record_id=r.id AND e.site_id IS DISTINCT FROM p_site_id))
  ) THEN
    RAISE EXCEPTION 'Cannot empty Trash with a live or foreign dependent' USING ERRCODE='23514';
  END IF;
  IF EXISTS (SELECT FROM public.record_categories WHERE site_id=p_site_id AND deleted_at IS NOT NULL AND system_key IS NOT NULL)
    OR EXISTS (SELECT FROM public.records WHERE site_id=p_site_id AND deleted_at IS NOT NULL
      AND (source_type IS NOT NULL OR source_id IS NOT NULL)) THEN
    RAISE EXCEPTION 'Cannot empty Trash containing system-managed items' USING ERRCODE='23514';
  END IF;

  INSERT INTO records_lock_private.empty_ticket VALUES (pg_current_xact_id(), p_site_id);
  -- Delete records directly; diagrams/nodes/edges/jobs cascade after the record
  -- is gone. One category DELETE removes all levels before SET NULL is fired.
  DELETE FROM public.records WHERE site_id=p_site_id AND deleted_at IS NOT NULL;
  GET DIAGNOSTICS recs = ROW_COUNT;
  DELETE FROM public.record_categories WHERE site_id=p_site_id AND deleted_at IS NOT NULL;
  GET DIAGNOSTICS cats = ROW_COUNT;
  DELETE FROM records_lock_private.empty_ticket WHERE xid=pg_current_xact_id();
  IF EXISTS (SELECT FROM public.records WHERE site_id=p_site_id AND deleted_at IS NOT NULL)
    OR EXISTS (SELECT FROM public.record_categories WHERE site_id=p_site_id AND deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Empty Trash did not remove all selected items' USING ERRCODE='23514';
  END IF;
  RETURN jsonb_build_object('site_id', p_site_id, 'affected_categories', cats, 'affected_records', recs);
END;
$$;
REVOKE ALL ON FUNCTION public.empty_record_trash(uuid), public.restore_all_record_trash(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.empty_record_trash(uuid), public.restore_all_record_trash(uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;