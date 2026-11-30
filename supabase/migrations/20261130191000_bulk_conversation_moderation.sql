BEGIN;

-- Workspace admission (including active license and blocked screens) is the
-- same for the aggregate and mutation. Row/location ACLs still apply to every
-- table read and write inside these SECURITY INVOKER functions.
CREATE FUNCTION public.can_access_conversation_moderation(p_site_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT coalesce(scope->>'role' IN ('owner', 'admin') OR (
    scope->>'role' IN ('collaborator', 'marketing') AND NOT (scope->'blocked_screens' ? 'chat')
  ), false)
  FROM public.read_workspace_screen_scope(p_site_id) AS scope;
$$;

-- Keep in sync with lib/chat/manual-intervention.ts. A receipt reverting to
-- pending does not make a dispatched team-member intervention a proposal.
CREATE FUNCTION public.is_bulk_chat_proposal(message_role text, metadata jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SECURITY INVOKER SET search_path = '' AS $$
  SELECT message_role <> 'team_member' OR (metadata->>'command_status' IS NULL
    AND metadata->>'dispatch_owner' IS DISTINCT FROM 'chat_intervention');
$$;

CREATE FUNCTION public.pending_conversation_count(p_site_id uuid)
RETURNS bigint LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF public.can_access_conversation_moderation(p_site_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Chat access denied' USING ERRCODE = '42501';
  END IF;
  -- The existing idx_messages_conversation_moderation partial index (20260915223000)
  -- covers both this EXISTS probe and the mutation's proposal discovery.
  -- Keep each probe parent-bound, not a hash of every tenant's proposals.
  RETURN (SELECT count(*) FROM public.conversations c
    WHERE c.site_id = p_site_id AND c.is_archived = false AND (
      c.status = 'pending' OR EXISTS (
        SELECT FROM public.messages m WHERE m.conversation_id = c.id
          AND m.custom_data->>'status' IN ('pending', 'accepted')
          AND public.is_bulk_chat_proposal(m.role, m.custom_data)
        OFFSET 0
      )
    ));
END;
$$;

CREATE FUNCTION public.moderate_pending_conversations(
  p_site_id uuid, p_action text, p_selected_conversation_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  parents uuid[];
  affected uuid[];
  messages_changed bigint;
  deleted bigint := 0;
  activated bigint;
  selected_deleted boolean := false;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('accept', 'reject') THEN
    RAISE EXCEPTION 'Invalid moderation action' USING ERRCODE = '22023';
  END IF;
  IF public.can_access_conversation_moderation(p_site_id) IS DISTINCT FROM true
     OR public.user_can(p_site_id, 'update') IS DISTINCT FROM true
     OR (p_action = 'reject' AND public.user_can(p_site_id, 'delete') IS DISTINCT FROM true) THEN
    RAISE EXCEPTION 'Chat moderation denied' USING ERRCODE = '42501';
  END IF;

  -- The message summary/inheritance triggers lock parents too. Lock only
  -- candidates, in a stable order, before touching children. No client list,
  -- pagination window or arbitrary message cutoff determines the operation.
  SELECT array_agg(id) INTO parents FROM (
    SELECT c.id FROM public.conversations c
    WHERE c.site_id = p_site_id AND c.is_archived = false AND EXISTS (
      SELECT FROM public.messages m WHERE m.conversation_id = c.id
        AND m.custom_data->>'status' IN ('pending', 'accepted')
        AND (p_action = 'reject' OR m.custom_data->>'status' = 'pending')
        AND public.is_bulk_chat_proposal(m.role, m.custom_data)
      OFFSET 0
    ) ORDER BY c.id FOR UPDATE OF c
  ) locked;

  -- Recheck the predicate on the actual write; delivery workers can update
  -- metadata between discovery and mutation. Preserve all unrelated JSON.
  IF p_action = 'accept' THEN
    WITH changed AS (
      UPDATE public.messages m SET custom_data = m.custom_data || '{"status":"accepted"}'::jsonb,
        updated_at = now()
      WHERE m.conversation_id = ANY(parents) AND m.custom_data->>'status' = 'pending'
        AND public.is_bulk_chat_proposal(m.role, m.custom_data)
      RETURNING m.conversation_id
    ) SELECT count(*), array_agg(DISTINCT conversation_id) INTO messages_changed, affected FROM changed;
  ELSE
    WITH changed AS (
      DELETE FROM public.messages m WHERE m.conversation_id = ANY(parents)
        AND m.custom_data->>'status' IN ('pending', 'accepted')
        AND public.is_bulk_chat_proposal(m.role, m.custom_data)
      RETURNING m.conversation_id
    ) SELECT count(*), array_agg(DISTINCT conversation_id) INTO messages_changed, affected FROM changed;

    -- This MUST be a separate statement, after the child DELETE and its
    -- exact-summary triggers. message_count includes even caller-hidden rows;
    -- never cascade a hidden message or a direct reply that won the lock.
    WITH removed AS (
      DELETE FROM public.conversations c WHERE c.site_id = p_site_id AND c.id = ANY(affected)
        AND c.is_archived = false AND c.message_count = 0
        AND NOT EXISTS (SELECT FROM public.messages m WHERE m.conversation_id = c.id)
      RETURNING c.id
    ) SELECT count(*), coalesce(bool_or(id = p_selected_conversation_id), false)
      INTO deleted, selected_deleted FROM removed;
  END IF;

  UPDATE public.conversations c SET status = 'active'
  WHERE c.site_id = p_site_id AND c.id = ANY(affected) AND c.is_archived = false
    AND (p_action = 'accept' OR c.message_count > 0 OR EXISTS (
      SELECT FROM public.messages m WHERE m.conversation_id = c.id));
  GET DIAGNOSTICS activated = ROW_COUNT;
  IF activated + deleted <> coalesce(cardinality(affected), 0) THEN
    RAISE EXCEPTION 'Moderation could not finalize affected conversations' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'accept' THEN RETURN jsonb_build_object('updatedCount', messages_changed); END IF;
  RETURN jsonb_build_object('deletedMessages', messages_changed, 'deletedConversations', deleted,
    'selectedConversationDeleted', selected_deleted);
END;
$$;

REVOKE ALL ON FUNCTION public.can_access_conversation_moderation(uuid), public.is_bulk_chat_proposal(text,jsonb),
  public.pending_conversation_count(uuid), public.moderate_pending_conversations(uuid,text,uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_access_conversation_moderation(uuid), public.is_bulk_chat_proposal(text,jsonb),
  public.pending_conversation_count(uuid), public.moderate_pending_conversations(uuid,text,uuid) TO authenticated;

COMMIT;