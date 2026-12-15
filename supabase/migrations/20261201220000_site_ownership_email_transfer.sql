BEGIN;
SET LOCAL lock_timeout = '5s';

-- Replaces the service-by-user-ID entry point. Keep its one-use owner guard.
REVOKE ALL ON FUNCTION public.transfer_site_ownership(uuid,uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE site_transfer_private.invitations (
  site_id uuid PRIMARY KEY REFERENCES public.sites(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL,
  email text NOT NULL,
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  expires_at timestamptz NOT NULL DEFAULT (clock_timestamp() + interval '24 hours')
);
REVOKE ALL ON site_transfer_private.invitations FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE site_transfer_private.invitations ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION site_transfer_private.invalidate_invitation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  DELETE FROM site_transfer_private.invitations WHERE site_id = OLD.id;
  RETURN NULL;
END $$;
CREATE TRIGGER invalidate_site_transfer AFTER UPDATE ON public.sites FOR EACH ROW
  WHEN (OLD.user_id IS DISTINCT FROM NEW.user_id OR OLD.archived_at IS DISTINCT FROM NEW.archived_at)
  EXECUTE FUNCTION site_transfer_private.invalidate_invitation();

CREATE FUNCTION site_transfer_private.lock_active_owner(s uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE u uuid;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN RAISE serialization_failure; END IF;
  SELECT user_id INTO u FROM public.sites WHERE id=s AND archived_at IS NULL FOR UPDATE;
  IF u IS NULL THEN RAISE no_data_found USING MESSAGE='Active site not found'; END IF;
  RETURN u;
END $$;

CREATE FUNCTION site_transfer_private.require_verified_request(s uuid, actor uuid) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE insufficient_privilege; END IF;
  IF actor IS NULL OR s IS NULL THEN RAISE invalid_parameter_value; END IF;
  IF site_transfer_private.lock_active_owner(s) <> actor THEN RAISE insufficient_privilege; END IF;
END $$;

-- No role switching, claim rewriting or session-flag authorization. Called
-- only after locking the site, authorizing the path and locking the Auth row.
CREATE FUNCTION site_transfer_private.complete_transfer(s uuid, former uuid, recipient uuid, email_key text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mirror uuid;
  target public.site_members%ROWTYPE;
  former_email text;
  reserved uuid[];
BEGIN
  IF former = recipient THEN RAISE invalid_parameter_value USING MESSAGE='Cannot transfer to self'; END IF;
  -- Member updates take a child lock before their license trigger locks sites.
  PERFORM 1 FROM public.site_members WHERE site_id=s ORDER BY id FOR UPDATE NOWAIT;
  SELECT user_id INTO mirror FROM public.site_ownership WHERE site_id=s FOR UPDATE NOWAIT;
  IF mirror NOT IN (former, recipient) THEN RAISE check_violation USING MESSAGE='Conflicting ownership'; END IF;

  -- Preserve unrelated active seats AND pending reservations across reranking.
  SELECT array_agg(id) INTO reserved FROM public.site_members
    WHERE site_id=s AND user_id IS DISTINCT FROM former AND status IN ('active','pending')
      AND NOT manually_disabled AND NOT license_suspended AND public.site_member_has_access_seat(id);

  SELECT * INTO target FROM public.site_members WHERE site_id=s AND user_id=recipient;
  IF NOT FOUND THEN
    -- A previously invited team member can have an unbound pending row. Bind
    -- only a unique such row, never another account or a rejected membership.
    BEGIN
      SELECT * INTO STRICT target FROM public.site_members WHERE site_id=s AND lower(email)=email_key;
    EXCEPTION WHEN no_data_found THEN NULL;
      WHEN too_many_rows THEN RAISE check_violation USING MESSAGE='Conflicting member email';
    END;
    IF target.id IS NOT NULL AND (target.user_id IS NOT NULL OR target.status IS DISTINCT FROM 'pending') THEN
      RAISE check_violation USING MESSAGE='Conflicting member email';
    END IF;
  END IF;
  IF target.id IS NOT NULL AND (target.status IS NULL OR target.status NOT IN ('active','pending') OR target.manually_disabled
      OR target.license_suspended OR NOT public.site_member_has_access_seat(target.id)) THEN
    RAISE invalid_parameter_value USING MESSAGE='Recipient membership is ineligible';
  END IF;

  UPDATE public.site_members SET role='admin',status='active',updated_at=now() WHERE site_id=s AND user_id=former;
  IF NOT FOUND THEN
    SELECT email INTO former_email FROM auth.users WHERE id=former FOR SHARE NOWAIT;
    IF nullif(btrim(former_email),'') IS NULL THEN RAISE check_violation USING MESSAGE='Missing former owner email'; END IF;
    INSERT INTO public.site_members(site_id,user_id,email,role,status) VALUES(s,former,former_email,'admin','active')
      ON CONFLICT (site_id,email) DO NOTHING;
    IF NOT FOUND THEN RAISE check_violation USING MESSAGE='Conflicting former owner email'; END IF;
  END IF;

  -- Move the reserved primary seat first. Inserting the external recipient as
  -- an ordinary member first would perform admission against the wrong owner.
  INSERT INTO site_transfer_private.approvals(transaction_id,site_id,old_owner,new_owner)
    VALUES(pg_current_xact_id(),s,former,recipient);
  UPDATE public.sites SET user_id=recipient WHERE id=s;
  IF target.id IS NULL THEN
    INSERT INTO public.site_members(site_id,user_id,email,role,status) VALUES(s,recipient,email_key,'owner','active');
  ELSE
    UPDATE public.site_members SET user_id=recipient,role='owner',status='active',updated_at=now() WHERE id=target.id;
  END IF;

  IF NOT EXISTS (SELECT FROM public.sites WHERE id=s AND user_id=recipient)
    OR NOT EXISTS (SELECT FROM public.site_ownership WHERE site_id=s AND user_id=recipient)
    OR NOT EXISTS (SELECT FROM public.site_members WHERE site_id=s AND user_id=recipient AND role='owner' AND status='active'
      AND NOT manually_disabled AND NOT license_suspended)
    OR NOT EXISTS (SELECT FROM public.site_members WHERE site_id=s AND user_id=former AND role='admin' AND status='active'
      AND NOT manually_disabled AND NOT license_suspended AND public.site_member_has_access_seat(id))
    OR EXISTS (SELECT FROM unnest(reserved) r(id) WHERE NOT EXISTS (SELECT FROM public.site_members m WHERE m.id=r.id
      AND NOT m.license_suspended AND NOT m.manually_disabled AND public.site_member_has_access_seat(m.id))) THEN
    RAISE check_violation USING MESSAGE='Cannot preserve transfer memberships and seats';
  END IF;
END $$;

CREATE FUNCTION public.request_site_ownership_transfer(p_site_id uuid,p_user_id uuid,p_email text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  email_key text := lower(btrim(p_email));
  recipient uuid;
  confirmed boolean;
  inactive boolean;
  previous_email text;
  invitation uuid;
BEGIN
  PERFORM site_transfer_private.require_verified_request(p_site_id,p_user_id);
  IF email_key IS NULL OR length(email_key)>254 OR email_key !~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+\.[^[:space:][:cntrl:]@]+$' THEN
    RAISE invalid_parameter_value USING MESSAGE='Invalid recipient email';
  END IF;
  DELETE FROM site_transfer_private.invitations WHERE site_id=p_site_id RETURNING email INTO previous_email;
  BEGIN
    SELECT u.id,u.email_confirmed_at IS NOT NULL,
      u.deleted_at IS NOT NULL OR u.is_anonymous IS NOT FALSE OR u.banned_until>clock_timestamp()
      INTO STRICT recipient,confirmed,inactive
      FROM auth.users u WHERE lower(u.email)=email_key FOR SHARE NOWAIT;
  EXCEPTION WHEN no_data_found THEN NULL;
    WHEN too_many_rows THEN RAISE invalid_parameter_value USING MESSAGE='Ambiguous recipient';
  END;
  IF recipient=p_user_id OR inactive THEN RAISE invalid_parameter_value USING MESSAGE='Ineligible recipient'; END IF;
  -- Reissue an intent even when an Auth invite has since created/confirmed
  -- the account. An expired but not superseded intent follows the same rule.
  IF confirmed AND previous_email IS DISTINCT FROM email_key THEN
    PERFORM site_transfer_private.complete_transfer(p_site_id,p_user_id,recipient,email_key);
    RETURN jsonb_build_object('status','transferred','newOwnerId',recipient);
  END IF;
  INSERT INTO site_transfer_private.invitations(site_id,owner_id,email) VALUES(p_site_id,p_user_id,email_key) RETURNING id INTO invitation;
  RETURN jsonb_build_object('status','invitation_required','invitationId',invitation);
END $$;

CREATE FUNCTION public.cancel_site_ownership_transfer(p_site_id uuid,p_user_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM site_transfer_private.require_verified_request(p_site_id,p_user_id);
  DELETE FROM site_transfer_private.invitations WHERE site_id=p_site_id;
  RETURN true;
END $$;

-- Both preview and acceptance require this live identity check. Read the
-- authoritative Auth row rather than JWT email, identities or user metadata.
CREATE FUNCTION site_transfer_private.require_recipient(email_key text) RETURNS uuid
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE recipient uuid;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL OR auth.jwt()->>'is_anonymous'='true' THEN
    RAISE insufficient_privilege;
  END IF;
  BEGIN
    SELECT id INTO STRICT recipient FROM auth.users WHERE lower(email)=email_key
      AND email_confirmed_at IS NOT NULL AND NOT is_anonymous AND deleted_at IS NULL
      AND (banned_until IS NULL OR banned_until<=clock_timestamp()) FOR SHARE NOWAIT;
  EXCEPTION WHEN too_many_rows THEN RAISE no_data_found;
  END;
  IF recipient<>auth.uid() THEN RAISE no_data_found; END IF;
  RETURN recipient;
END $$;

CREATE FUNCTION public.read_site_ownership_invitation(p_invitation_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE email_key text; site_name text;
BEGIN
  SELECT i.email,s.name INTO STRICT email_key,site_name FROM site_transfer_private.invitations i
    JOIN public.sites s ON s.id=i.site_id AND s.user_id=i.owner_id AND s.archived_at IS NULL
    WHERE i.id=p_invitation_id AND i.expires_at>clock_timestamp();
  PERFORM site_transfer_private.require_recipient(email_key);
  RETURN site_name;
END $$;

CREATE FUNCTION public.accept_site_ownership_transfer(p_invitation_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  intent site_transfer_private.invitations%ROWTYPE;
  recipient uuid;
  s uuid;
  former uuid;
BEGIN
  -- Read only the routing key before locking. Recheck everything AFTER the
  -- site lock so an archive, cancel, reissue or simultaneous accept wins once.
  SELECT site_id INTO s FROM site_transfer_private.invitations WHERE id=p_invitation_id;
  IF NOT FOUND THEN RAISE no_data_found; END IF;
  former := site_transfer_private.lock_active_owner(s);
  SELECT * INTO intent FROM site_transfer_private.invitations WHERE site_id=s AND id=p_invitation_id AND owner_id=former;
  IF NOT FOUND THEN RAISE no_data_found; END IF;
  recipient := site_transfer_private.require_recipient(intent.email);
  IF intent.expires_at<=clock_timestamp() THEN RAISE no_data_found; END IF;
  PERFORM site_transfer_private.complete_transfer(s,former,recipient,intent.email);
  -- The owner-change trigger consumes the intent in the same transaction.
  RETURN s;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA site_transfer_private FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.request_site_ownership_transfer(uuid,uuid,text), public.cancel_site_ownership_transfer(uuid,uuid),
  public.accept_site_ownership_transfer(uuid), public.read_site_ownership_invitation(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.request_site_ownership_transfer(uuid,uuid,text), public.cancel_site_ownership_transfer(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.accept_site_ownership_transfer(uuid), public.read_site_ownership_invitation(uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;