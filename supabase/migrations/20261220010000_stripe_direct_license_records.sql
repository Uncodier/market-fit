BEGIN;
SET LOCAL lock_timeout = '5s';

-- Purchases belong to a confirmed mailbox, not to a checkout-supplied user or site.
CREATE TABLE public.stripe_direct_licenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text NOT NULL CHECK (sku IN ('engine_lifetime','foundry_lifetime','credits_monthly')),
  plan_id text GENERATED ALWAYS AS (CASE sku WHEN 'engine_lifetime' THEN 'engine'
    WHEN 'foundry_lifetime' THEN 'foundry' ELSE 'credits' END) STORED,
  purchaser_email text NOT NULL CHECK (length(purchaser_email) BETWEEN 3 AND 254 AND
    purchaser_email = lower(btrim(purchaser_email)) AND purchaser_email ~ '^[^[:space:]@]+@[^[:space:]@]+$'),
  checkout_session_id text NOT NULL UNIQUE CHECK (checkout_session_id ~ '^cs_(test_|live_)?[A-Za-z0-9]+$'),
  subscription_id text UNIQUE CHECK (subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','revoked')),
  -- Monthly bindings survive expiry, suspension and reversals. A deleted site must
  -- never turn the same paid subscription into a new redeemable license.
  site_id uuid REFERENCES public.sites(id) ON DELETE RESTRICT,
  current_period_start timestamptz,
  current_period_end timestamptz,
  payment_intent_id text NOT NULL CHECK (payment_intent_id ~ '^pi_[A-Za-z0-9]+$'),
  observed_at timestamptz NOT NULL CHECK (isfinite(observed_at)),
  saved_window timestamptz,
  saved_plan_used numeric NOT NULL DEFAULT 0 CHECK(saved_plan_used >= 0),
  CHECK (CASE WHEN sku='credits_monthly' THEN subscription_id IS NOT NULL AND current_period_start IS NOT NULL
    AND current_period_end IS NOT NULL AND isfinite(current_period_start) AND isfinite(current_period_end)
    AND current_period_end > current_period_start AND current_period_end <= current_period_start + interval '32 days'
    ELSE subscription_id IS NULL AND current_period_start IS NULL AND current_period_end IS NULL END)
);
CREATE INDEX stripe_direct_license_email ON public.stripe_direct_licenses(purchaser_email,id);
CREATE INDEX stripe_direct_license_site ON public.stripe_direct_licenses(site_id) WHERE site_id IS NOT NULL;

CREATE TABLE public.stripe_direct_license_payments (
  payment_intent_id text PRIMARY KEY,
  license_id uuid NOT NULL REFERENCES public.stripe_direct_licenses(id),
  invoice_id text UNIQUE CHECK (invoice_id ~ '^in_[A-Za-z0-9]+$'),
  period_start timestamptz, period_end timestamptz,
  UNIQUE(license_id, period_start)
);
-- Irreversible observations also fence events received before settlement. The
-- subscription hold is reversible only by a later, independently verified read.
CREATE TABLE public.stripe_direct_license_fences (
  stripe_id text PRIMARY KEY,
  terminal boolean NOT NULL,
  observed_at timestamptz NOT NULL CHECK(isfinite(observed_at))
);
-- Created at the first clean redemption (no preexisting Stripe customer). From
-- then on every ordinary site checkout is known, separately from credit packs.
CREATE TABLE public.direct_license_checkout_guards (
  site_id uuid PRIMARY KEY REFERENCES public.sites(id) ON DELETE CASCADE,
  blocked_until timestamptz NOT NULL DEFAULT '-infinity'
);
ALTER TABLE public.direct_license_checkout_guards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.direct_license_checkout_guards FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.stripe_direct_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stripe_direct_license_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stripe_direct_license_fences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stripe_direct_licenses,public.stripe_direct_license_payments,public.stripe_direct_license_fences
  FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.stripe_direct_licenses,public.stripe_direct_license_payments TO service_role;

ALTER TABLE public.billing ADD COLUMN direct_license_id uuid REFERENCES public.stripe_direct_licenses(id),
  ADD COLUMN direct_license_period_end timestamptz,
  ADD CONSTRAINT billing_direct_license_binding CHECK (
    (direct_license_id IS NULL AND direct_license_period_end IS NULL AND plan IS DISTINCT FROM 'credits') OR
    (direct_license_id IS NOT NULL AND stripe_subscription_id IS NULL AND paid_subscription_invoice_id IS NULL
      AND ((plan IN ('engine','foundry') AND direct_license_period_end IS NULL) OR
        (plan='credits' AND direct_license_period_end IS NOT NULL))));
CREATE UNIQUE INDEX billing_one_direct_projection ON public.billing(direct_license_id) WHERE direct_license_id IS NOT NULL;

CREATE FUNCTION public.direct_license_actor_email(p_actor uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT lower(btrim(u.email)) FROM auth.users u WHERE u.id=p_actor AND u.email_confirmed_at IS NOT NULL
    AND u.deleted_at IS NULL AND u.is_anonymous IS NOT TRUE AND (u.banned_until IS NULL OR u.banned_until<=now());
$$;
CREATE FUNCTION public.direct_license_manager(p_site uuid,p_actor uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (SELECT FROM public.sites s WHERE s.id=p_site AND s.archived_at IS NULL AND
    (s.user_id=p_actor OR EXISTS (SELECT FROM public.site_members m WHERE m.site_id=s.id AND m.user_id=p_actor
      AND m.status='active' AND public.site_member_has_effective_license(m.id) AND (m.role IN ('owner','admin')
        OR EXISTS(SELECT FROM public.site_ownership o WHERE o.site_id=s.id AND o.user_id=p_actor)))));
$$;
CREATE FUNCTION public.list_my_direct_licenses() RETURNS TABLE(id uuid,sku text,plan_id text,status text,site_id uuid,current_period_end timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT l.id,l.sku,l.plan_id,CASE WHEN l.status='active' AND l.current_period_end<=clock_timestamp() THEN 'expired'
    ELSE l.status END,l.site_id,l.current_period_end FROM public.stripe_direct_licenses l
  WHERE l.purchaser_email=public.direct_license_actor_email(auth.uid()) ORDER BY l.id;
$$;
CREATE FUNCTION public.get_direct_license_receipt(p_checkout_session_id text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT sku FROM public.stripe_direct_licenses WHERE checkout_session_id=p_checkout_session_id
    AND status='active' AND (current_period_end IS NULL OR current_period_end>clock_timestamp());
$$;
CREATE FUNCTION public.list_my_direct_license_sites() RETURNS TABLE(id uuid,name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH actors_sites AS (
    SELECT s.id FROM public.sites s WHERE s.user_id=auth.uid()
    UNION SELECT m.site_id FROM public.site_members m WHERE m.user_id=auth.uid() AND m.status='active'
  ) SELECT s.id,s.name::text FROM actors_sites a JOIN public.sites s ON s.id=a.id
    WHERE public.direct_license_actor_email(auth.uid()) IS NOT NULL AND public.direct_license_manager(s.id,auth.uid())
    ORDER BY s.name,s.id;
$$;
REVOKE ALL ON FUNCTION public.direct_license_actor_email(uuid),public.direct_license_manager(uuid,uuid),
  public.list_my_direct_licenses(),public.list_my_direct_license_sites(),public.get_direct_license_receipt(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.list_my_direct_licenses(),public.list_my_direct_license_sites() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_direct_license_receipt(text) TO service_role;
COMMIT;