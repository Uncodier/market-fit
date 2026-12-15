BEGIN;
SET LOCAL lock_timeout = '5s';

-- The primary key is the transaction ID, not a caller-settable session flag.
-- Only the definer RPC can issue an approval; the trigger consumes it once.
CREATE SCHEMA site_transfer_private;
REVOKE ALL ON SCHEMA site_transfer_private FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE site_transfer_private.approvals (
  transaction_id xid8 PRIMARY KEY, site_id uuid NOT NULL,
  old_owner uuid NOT NULL, new_owner uuid NOT NULL
);
REVOKE ALL ON site_transfer_private.approvals FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION site_transfer_private.guard_primary_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  DELETE FROM site_transfer_private.approvals WHERE transaction_id = pg_current_xact_id()
    AND site_id = OLD.id AND site_id = NEW.id AND old_owner = OLD.user_id AND new_owner = NEW.user_id;
  IF NOT FOUND THEN
    RAISE insufficient_privilege USING MESSAGE = 'Primary ownership changes require a verified transfer';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION site_transfer_private.guard_primary_owner() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER guard_primary_site_owner AFTER UPDATE ON public.sites FOR EACH ROW
  WHEN (OLD.user_id IS DISTINCT FROM NEW.user_id) EXECUTE FUNCTION site_transfer_private.guard_primary_owner();

CREATE FUNCTION public.transfer_site_ownership(p_site_id uuid, p_user_id uuid, p_new_owner_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  site public.sites%ROWTYPE;
  mirror_owner uuid;
  former_email text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE insufficient_privilege USING MESSAGE = 'Password-verified service access is required';
  END IF;
  IF p_site_id IS NULL OR p_user_id IS NULL OR p_new_owner_id IS NULL OR p_user_id = p_new_owner_id THEN
    RAISE invalid_parameter_value USING MESSAGE = 'A site and two distinct users are required';
  END IF;
  -- Serialize with archival, member edits and license reconciliation before
  -- checking the actor or recipient. Do not authorize using a stale snapshot.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE serialization_failure USING MESSAGE = 'Transfer requires READ COMMITTED';
  END IF;
  SELECT * INTO site FROM public.sites WHERE id = p_site_id FOR UPDATE;
  IF NOT FOUND OR site.archived_at IS NOT NULL THEN
    RAISE no_data_found USING MESSAGE = 'Active site not found';
  END IF;
  IF site.user_id IS DISTINCT FROM p_user_id THEN
    RAISE insufficient_privilege USING MESSAGE = 'Only the current primary owner can transfer';
  END IF;
  -- Member UPDATE takes its row lock before the license trigger locks sites.
  -- Do not wait on a competing edit while holding the site lock.
  PERFORM 1 FROM public.site_members WHERE site_id = p_site_id AND user_id IN (p_user_id, p_new_owner_id)
    ORDER BY id FOR UPDATE NOWAIT;
  IF NOT EXISTS (SELECT FROM public.site_members m WHERE m.site_id = p_site_id AND m.user_id = p_new_owner_id
    AND m.status = 'active' AND NOT m.manually_disabled AND NOT m.license_suspended
    AND public.site_member_has_access_seat(m.id)) THEN
    RAISE invalid_parameter_value USING MESSAGE = 'Recipient must be an active licensed site member';
  END IF;
  -- The Team list treats never-signed-in accounts as pending. A stale active
  -- member row also outlives a soft delete or ban. Keep Auth status stable
  -- through commit; do not wait on account maintenance while holding the site.
  PERFORM 1 FROM auth.users WHERE id = p_new_owner_id AND last_sign_in_at IS NOT NULL
    AND deleted_at IS NULL AND NOT is_anonymous AND (banned_until IS NULL OR banned_until <= clock_timestamp())
    FOR SHARE NOWAIT;
  IF NOT FOUND THEN
    RAISE invalid_parameter_value USING MESSAGE = 'Recipient must have an active signed-in account';
  END IF;
  SELECT user_id INTO mirror_owner FROM public.site_ownership WHERE site_id = p_site_id FOR UPDATE NOWAIT;
  IF mirror_owner NOT IN (p_user_id, p_new_owner_id) THEN
    RAISE check_violation USING MESSAGE = 'Resolve conflicting ownership before transfer';
  END IF;

  -- Create/activate the former owner's admin membership while the primary
  -- seat is still reserved for them. Never claim a pending invitation by email.
  UPDATE public.site_members SET role = 'admin', status = 'active', updated_at = now()
    WHERE site_id = p_site_id AND user_id = p_user_id;
  IF NOT FOUND THEN
    SELECT email INTO former_email FROM auth.users WHERE id = p_user_id;
    IF nullif(btrim(former_email), '') IS NULL THEN
      RAISE check_violation USING MESSAGE = 'Cannot create a membership for the former owner';
    END IF;
    INSERT INTO public.site_members(site_id, user_id, role, status, email)
      VALUES (p_site_id, p_user_id, 'admin', 'active', former_email)
      ON CONFLICT (site_id, email) DO NOTHING;
    IF NOT FOUND THEN
      RAISE check_violation USING MESSAGE = 'Resolve conflicting member email before transfer';
    END IF;
  END IF;

  INSERT INTO site_transfer_private.approvals VALUES (pg_current_xact_id(), p_site_id, p_user_id, p_new_owner_id);
  -- Existing triggers upsert site_ownership and reconcile seats/settings.
  UPDATE public.sites SET user_id = p_new_owner_id WHERE id = p_site_id;
  UPDATE public.site_members SET role = 'owner', updated_at = now() WHERE site_id = p_site_id AND user_id = p_new_owner_id;
  IF NOT EXISTS (SELECT FROM public.sites WHERE id = p_site_id AND user_id = p_new_owner_id)
    OR NOT EXISTS (SELECT FROM public.site_ownership WHERE site_id = p_site_id AND user_id = p_new_owner_id)
    OR NOT EXISTS (SELECT FROM public.site_members WHERE site_id = p_site_id AND user_id = p_new_owner_id AND role = 'owner'
      AND status = 'active' AND NOT license_suspended AND NOT manually_disabled)
    OR NOT EXISTS (SELECT FROM public.site_members m WHERE m.site_id = p_site_id AND m.user_id = p_user_id
      AND m.role = 'admin' AND m.status = 'active' AND NOT m.license_suspended AND NOT m.manually_disabled
      AND public.site_member_has_access_seat(m.id)) THEN
    RAISE check_violation USING MESSAGE = 'Cannot preserve the owner and administrator memberships';
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.transfer_site_ownership(uuid,uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.transfer_site_ownership(uuid,uuid,uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
