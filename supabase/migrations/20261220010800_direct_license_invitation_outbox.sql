BEGIN;
SET LOCAL lock_timeout = '5s';

-- One durable delivery intent per *new* settled license. No mailbox copy,
-- bearer token, provider response or exception text is retained here.
CREATE TABLE public.direct_license_invites (
  license_id uuid PRIMARY KEY REFERENCES public.stripe_direct_licenses(id),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN
    ('pending','sending','accepted','existing_account','not_needed','review')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  attempt_id uuid,
  next_check_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((state IN ('sending','review')) = (attempt_id IS NOT NULL))
);
CREATE INDEX direct_license_invites_ready ON public.direct_license_invites(next_check_at,license_id)
  WHERE state IN ('pending','sending');
ALTER TABLE public.direct_license_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.direct_license_invites FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT (license_id,state,attempts,next_check_at,updated_at) ON public.direct_license_invites TO service_role;

CREATE FUNCTION public.enqueue_direct_license_invite() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  INSERT INTO public.direct_license_invites(license_id) VALUES (NEW.id);
  RETURN NEW;
END;
$$;
CREATE TRIGGER enqueue_direct_license_invite AFTER INSERT ON public.stripe_direct_licenses
  FOR EACH ROW EXECUTE FUNCTION public.enqueue_direct_license_invite();

CREATE FUNCTION public.claim_direct_license_invite(p_license_id uuid,p_expected_email text,p_attempt_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE l public.stripe_direct_licenses%ROWTYPE; item public.direct_license_invites%ROWTYPE;
BEGIN
  SELECT * INTO l FROM public.stripe_direct_licenses WHERE id=p_license_id FOR SHARE;
  -- Only the authenticated worker omits the expected address; Stripe supplies
  -- it as an extra binding. Neither chooses the address passed to Auth.
  IF NOT FOUND OR p_attempt_id IS NULL OR (p_expected_email IS NOT NULL AND
    l.purchaser_email IS DISTINCT FROM lower(btrim(p_expected_email))) THEN
    RAISE EXCEPTION 'Invitation binding unavailable';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('direct-invite:' || l.purchaser_email,0));
  SELECT * INTO item FROM public.direct_license_invites WHERE license_id=l.id FOR UPDATE;
  IF NOT FOUND OR item.state IN ('accepted','existing_account','not_needed') THEN
    RETURN '{"action":"done"}';
  END IF;
  IF l.status='revoked' OR l.purchaser_user_id IS NOT NULL THEN
    UPDATE public.direct_license_invites SET state='not_needed',attempt_id=NULL,updated_at=now() WHERE license_id=l.id;
    RETURN '{"action":"done"}';
  END IF;
  IF l.status <> 'active' OR l.current_period_start > now() OR l.current_period_end <= now() THEN
    RETURN '{"action":"done"}'; -- May become eligible again after verified settlement.
  END IF;
  IF NOT EXISTS (SELECT FROM public.stripe_direct_license_payments p WHERE p.license_id=l.id
    AND p.payment_intent_id=l.payment_intent_id AND p.period_start IS NOT DISTINCT FROM l.current_period_start
    AND p.period_end IS NOT DISTINCT FROM l.current_period_end) THEN RAISE EXCEPTION 'Paid evidence unavailable'; END IF;
  IF item.state='sending' AND item.next_check_at > now() THEN RETURN '{"action":"wait"}'; END IF;

  -- Existing accounts (confirmed, pending confirmation, suspended, or already
  -- invited) use normal Auth. This lookup NEVER grants the license. Only the
  -- redemption RPC checks mailbox verification and immutable purchaser ID.
  IF EXISTS (SELECT FROM auth.users u WHERE lower(u.email)=l.purchaser_email AND u.deleted_at IS NULL) THEN
    UPDATE public.direct_license_invites SET state='existing_account',attempt_id=NULL,updated_at=now() WHERE license_id=l.id;
    RETURN '{"action":"done"}';
  END IF;
  -- Auth invite has no send idempotency key. A crashed sender or lost reply is
  -- NOT proof of non-delivery. Preserve the old attempt for late acknowledgement.
  IF item.state IN ('sending','review') THEN
    UPDATE public.direct_license_invites SET state='review',updated_at=now() WHERE license_id=l.id AND state='sending';
    RETURN '{"action":"review"}';
  END IF;
  IF item.next_check_at > now() THEN RETURN '{"action":"wait"}'; END IF;
  -- Two purchases by the same new mailbox must not generate concurrent invites.
  IF EXISTS (SELECT FROM public.stripe_direct_licenses other JOIN public.direct_license_invites i ON i.license_id=other.id
    WHERE other.purchaser_email=l.purchaser_email AND i.state IN ('sending','review') AND other.purchaser_user_id IS NULL) THEN
    UPDATE public.direct_license_invites SET next_check_at=now()+interval '10 minutes',updated_at=now() WHERE license_id=l.id;
    RETURN '{"action":"wait"}';
  END IF;
  UPDATE public.direct_license_invites SET state='sending',attempt_id=p_attempt_id,attempts=attempts+1,
    updated_at=now(),next_check_at=now()+interval '10 minutes' WHERE license_id=l.id;
  RETURN jsonb_build_object('action','send','email',l.purchaser_email,'attempt_id',p_attempt_id);
END;
$$;

CREATE FUNCTION public.finish_direct_license_invite(p_license_id uuid,p_attempt_id uuid,p_result text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF p_result IS NULL OR p_result NOT IN ('accepted','retry','review') THEN RAISE EXCEPTION 'Invalid invite result'; END IF;
  UPDATE public.direct_license_invites SET state=CASE WHEN p_result='retry' THEN 'pending' ELSE p_result END,
    attempt_id=CASE WHEN p_result='review' THEN p_attempt_id ELSE NULL END,
    updated_at=now(), next_check_at=now()+interval '1 minute' * least(attempts,60)
    WHERE license_id=p_license_id AND attempt_id=p_attempt_id AND state IN ('sending','review');
  RETURN FOUND;
END;
$$;

-- Fixed-size repair batch. Ineligible, pre-migration, or ambiguous sends are
-- never a new automatic dispatch. Return only IDs; each claim rechecks Auth/coverage.
CREATE FUNCTION public.due_direct_license_invites() RETURNS TABLE(license_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT i.license_id FROM public.direct_license_invites i JOIN public.stripe_direct_licenses l ON l.id=i.license_id
    WHERE i.state IN ('pending','sending') AND i.next_check_at<=now() AND l.status='active' AND l.purchaser_user_id IS NULL
      AND (l.current_period_start IS NULL OR l.current_period_start<=now()) AND (l.current_period_end IS NULL OR l.current_period_end>now())
    ORDER BY i.next_check_at,i.license_id LIMIT 5;
$$;
REVOKE ALL ON FUNCTION public.enqueue_direct_license_invite(),public.due_direct_license_invites(),
  public.claim_direct_license_invite(uuid,text,uuid), public.finish_direct_license_invite(uuid,uuid,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.due_direct_license_invites(),public.claim_direct_license_invite(uuid,text,uuid),
  public.finish_direct_license_invite(uuid,uuid,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;