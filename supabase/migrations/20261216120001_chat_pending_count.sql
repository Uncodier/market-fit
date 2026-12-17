BEGIN;
SET LOCAL lock_timeout = '2s';

-- Only bypass the reviewed presentation wrapper: it adds Canvas and assistant
-- flags, never grants Chat access. Stop for review if that contract has drifted.
DO $$
BEGIN
  IF EXISTS (
    SELECT FROM (VALUES
      ('public.read_workspace_screen_scope(uuid)'::regprocedure, 'a0ba9c6db0f36b80d5ccbf6a36ece98c'),
      ('public.workspace_screen_scope_before_canvas(uuid)'::regprocedure, 'f06a239ca935989e87a7ddc7c39fdcc6'),
      ('public.can_access_conversation_moderation(uuid)'::regprocedure, '743e1761ec15c9f084061d854f82533b'),
      ('public.pending_conversation_count(uuid)'::regprocedure, '8dd2e43307aa9025d3a085ddc045b350')
    ) AS expected(signature, digest)
    JOIN pg_catalog.pg_proc p ON p.oid = expected.signature
    WHERE md5(p.prosrc) <> expected.digest OR p.prosecdef OR p.provolatile <> 's'
      OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']
  ) THEN RAISE EXCEPTION 'Unexpected Chat count or workspace authorization definition'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.can_access_conversation_moderation(p_site_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT coalesce(scope->>'role' IN ('owner', 'admin') OR (
    scope->>'role' IN ('collaborator', 'marketing') AND NOT (scope->'blocked_screens' ? 'chat')
  ), false)
  FROM public.workspace_screen_scope_before_canvas(p_site_id) AS scope;
$$;

CREATE OR REPLACE FUNCTION public.pending_conversation_count(p_site_id uuid)
RETURNS bigint LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF public.can_access_conversation_moderation(p_site_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Chat access denied' USING ERRCODE = '42501';
  END IF;

  -- One caller-visible site scan, not one independently authorized messages
  -- query per parent. The two sets are disjoint even when c.status is NULL.
  -- Pass the non-pending IDs to the existing partial moderation index, not a
  -- scan of every tenant's proposals. No cap on parents or proposal rows.
  RETURN (WITH visible AS MATERIALIZED (
    SELECT c.id, c.status FROM public.conversations c
    WHERE c.site_id = p_site_id AND c.is_archived = false
  ) SELECT (SELECT count(*) FROM visible WHERE status = 'pending') +
    (SELECT count(DISTINCT m.conversation_id) FROM public.messages m
     WHERE m.conversation_id = ANY(ARRAY(SELECT id FROM visible WHERE status IS DISTINCT FROM 'pending'))
       AND m.custom_data->>'status' IN ('pending', 'accepted')
       AND public.is_bulk_chat_proposal(m.role, m.custom_data)));
END;
$$;

COMMIT;