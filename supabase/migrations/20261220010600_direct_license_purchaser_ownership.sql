BEGIN;
SET LOCAL lock_timeout='5s';

-- The checkout address remains Stripe evidence. Keep the pin even if Auth
-- deletes the account: a cascading or SET NULL FK would reopen the purchase.
ALTER TABLE public.stripe_direct_licenses ADD COLUMN purchaser_user_id uuid;
COMMENT ON COLUMN public.stripe_direct_licenses.purchaser_user_id IS
  'Immutable Auth ID of the first verified redeemer. NULL means pending.';

-- Older redemptions did not record an actor. Do not infer one from today's
-- mailbox or site manager. Stop the whole upgrade for reviewed reconciliation.
ALTER TABLE public.stripe_direct_licenses ADD CONSTRAINT direct_license_redeemer_required
  CHECK (purchaser_user_id IS NOT NULL OR (site_id IS NULL AND saved_window IS NULL AND saved_plan_used=0));
CREATE INDEX stripe_direct_license_purchaser ON public.stripe_direct_licenses(purchaser_user_id,id)
  WHERE purchaser_user_id IS NOT NULL;

CREATE FUNCTION public.direct_license_matches_purchaser(p_owner uuid,p_checkout_email text,p_actor uuid,p_verified_email text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
  SELECT p_actor IS NOT NULL AND nullif(p_verified_email,'') IS NOT NULL AND
    CASE WHEN p_owner IS NULL THEN p_checkout_email=p_verified_email ELSE p_owner=p_actor END;
$$;
REVOKE ALL ON FUNCTION public.direct_license_matches_purchaser(uuid,text,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.guard_direct_license_purchaser() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.purchaser_user_id IS NULL THEN RETURN NEW; END IF;
  ELSIF OLD.purchaser_email=NEW.purchaser_email THEN
    IF OLD.purchaser_user_id IS NOT DISTINCT FROM NEW.purchaser_user_id THEN RETURN NEW; END IF;
    IF OLD.purchaser_user_id IS NULL AND OLD.site_id IS NULL AND NEW.site_id IS NOT NULL THEN
      -- Serialize first binding with Auth address, eligibility and deletion changes.
      PERFORM 1 FROM auth.users u WHERE u.id=NEW.purchaser_user_id FOR SHARE;
      IF FOUND AND public.direct_license_actor_email(NEW.purchaser_user_id)=OLD.purchaser_email THEN RETURN NEW; END IF;
    END IF;
  END IF;
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='License purchaser cannot be changed';
END;
$$;
REVOKE ALL ON FUNCTION public.guard_direct_license_purchaser() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER direct_license_purchaser_guard BEFORE INSERT OR UPDATE OF purchaser_user_id,purchaser_email
  ON public.stripe_direct_licenses FOR EACH ROW EXECUTE FUNCTION public.guard_direct_license_purchaser();

CREATE OR REPLACE FUNCTION public.list_my_direct_licenses()
RETURNS TABLE(id uuid,sku text,plan_id text,status text,site_id uuid,current_period_end timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH actor AS MATERIALIZED (SELECT auth.uid() AS uid,public.direct_license_actor_email(auth.uid()) AS email)
  SELECT l.id,l.sku,l.plan_id,CASE WHEN l.status='active' AND l.current_period_end<=clock_timestamp() THEN 'expired'
    ELSE l.status END,l.site_id,l.current_period_end FROM public.stripe_direct_licenses l CROSS JOIN actor a
  WHERE nullif(a.email,'') IS NOT NULL AND (l.purchaser_user_id=a.uid OR
    (l.purchaser_user_id IS NULL AND l.purchaser_email=a.email)) ORDER BY l.id;
$$;

-- Change only the identity predicates and the atomic attachment. Preserve the
-- installed manager checks, checkout lease handling, lock order and projection.
DO $ownership$
DECLARE sig regprocedure; body text; change record;
BEGIN
  FOREACH sig IN ARRAY ARRAY['public.redeem_direct_license_checked(uuid,uuid,uuid,text,uuid)'::regprocedure,
      'public.deactivate_direct_license(uuid,uuid,uuid)'::regprocedure] LOOP
    body:=pg_get_functiondef(sig);
    FOR change IN SELECT * FROM (VALUES
      ('purchaser_email=public.direct_license_actor_email(p_actor_id) FOR UPDATE',
       'public.direct_license_matches_purchaser(purchaser_user_id,purchaser_email,p_actor_id,public.direct_license_actor_email(p_actor_id)) FOR UPDATE',false),
      ('l.purchaser_email IS DISTINCT FROM public.direct_license_actor_email(p_actor_id)',
       'NOT public.direct_license_matches_purchaser(l.purchaser_user_id,l.purchaser_email,p_actor_id,public.direct_license_actor_email(p_actor_id))',false),
      ('SET site_id=p_site_id WHERE id=p_license_id AND site_id IS NULL',
       'SET purchaser_user_id=coalesce(purchaser_user_id,p_actor_id),site_id=p_site_id WHERE id=p_license_id AND site_id IS NULL',true)
    ) AS v(seam,replacement,redeem_only) LOOP
      IF change.redeem_only AND sig='public.deactivate_direct_license(uuid,uuid,uuid)'::regprocedure THEN CONTINUE; END IF;
      IF array_length(string_to_array(body,change.seam),1) IS DISTINCT FROM 2 THEN
        RAISE EXCEPTION 'Review direct license ownership prerequisite: %',sig; END IF;
      body:=replace(body,change.seam,change.replacement);
    END LOOP;
    EXECUTE body;
  END LOOP;
END;
$ownership$;

NOTIFY pgrst,'reload schema';
COMMIT;
