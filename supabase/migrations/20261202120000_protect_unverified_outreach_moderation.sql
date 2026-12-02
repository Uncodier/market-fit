-- Both count and mutation RPCs use this predicate, including on the final write.
CREATE OR REPLACE FUNCTION public.is_bulk_chat_proposal(message_role text, metadata jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SECURITY INVOKER SET search_path = '' AS $$
  SELECT metadata->>'status' IS DISTINCT FROM 'unverified'
    AND metadata #>> '{outreach_delivery,state}' IS DISTINCT FROM 'dispatching'
    AND (message_role <> 'team_member' OR (metadata->>'command_status' IS NULL
      AND metadata->>'dispatch_owner' IS DISTINCT FROM 'chat_intervention'));
$$;
