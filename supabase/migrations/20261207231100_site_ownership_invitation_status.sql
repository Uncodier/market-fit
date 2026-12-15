BEGIN;

-- Keep the invitation table private. Only a primary owner can read the expiry
-- of their site's active invitation; never return the recipient or token.
CREATE FUNCTION public.read_site_ownership_invitation_expiry(p_site_id uuid)
RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT i.expires_at
  FROM site_transfer_private.invitations AS i
  JOIN public.sites AS s ON s.id = i.site_id AND s.user_id = i.owner_id
  WHERE s.id = p_site_id
    AND s.user_id = auth.uid()
    AND s.archived_at IS NULL
    AND public.current_user_site_role(p_site_id) IN ('owner', 'admin')
    AND i.expires_at > statement_timestamp();
$$;

REVOKE ALL ON FUNCTION public.read_site_ownership_invitation_expiry(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.read_site_ownership_invitation_expiry(uuid) TO authenticated;

COMMIT;