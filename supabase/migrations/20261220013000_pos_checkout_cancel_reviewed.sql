BEGIN;
SET LOCAL lock_timeout = '5s';

-- Extend the existing decision only for finished, reviewed attempts whose order
-- was independently cancelled. Never cancel an order or undo business writes.
CREATE FUNCTION public.pos_checkout_cancel_reviewed(
  p_site_id uuid, p_mutation_id text, p_actor_id uuid, p_reason text,
  p_order_id uuid, p_fingerprint text, p_location_id uuid, p_register_id uuid,
  p_payments jsonb, p_atomic_payment boolean, p_lines jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  decision jsonb; a public.pos_checkout_attempts%ROWTYPE;
  o public.sale_orders%ROWTYPE; s public.sales%ROWTYPE;
BEGIN
  -- The inner function reauthorizes the actor, locks admission and the attempt
  -- for this transaction, and handles successful, recorded and in-flight work.
  decision := public.pos_checkout_cancel_outcome(p_site_id,p_mutation_id,p_actor_id,p_reason,
    p_order_id,p_fingerprint,p_location_id,p_register_id,p_payments,p_atomic_payment);
  IF decision IS DISTINCT FROM '{"state":"review_required"}'::jsonb OR p_fingerprint IS NULL
    OR (jsonb_array_length(p_payments)>0 AND p_atomic_payment IS NOT TRUE) THEN RETURN decision; END IF;

  SELECT * INTO a FROM public.pos_checkout_attempts
    WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id FOR UPDATE;
  IF NOT FOUND OR a.state IS DISTINCT FROM 'review_required' OR a.actor_id IS DISTINCT FROM p_actor_id
    OR a.fingerprint IS DISTINCT FROM p_fingerprint OR a.requested_order_id IS DISTINCT FROM p_order_id
    OR a.order_id IS DISTINCT FROM p_order_id OR a.sale_id IS NOT NULL OR a.result IS NOT NULL
    OR a.cancelled_at IS NOT NULL THEN RETURN decision; END IF;

  IF p_order_id IS NOT NULL THEN
    SELECT * INTO o FROM public.sale_orders WHERE site_id=p_site_id AND id=p_order_id FOR UPDATE;
    IF NOT FOUND THEN RETURN decision; END IF;
  ELSE
    -- A failed, unpaid send may have saved an order before it could link it.
    -- Time alone is never evidence: require a unique actor/site creation and
    -- exact original per-line identities, catalog IDs and quantities under lock.
    IF p_register_id IS NOT NULL OR p_location_id IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
      OR jsonb_array_length(p_lines)=0 OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_lines) l WHERE l->>'key' IS NULL
          OR l->>'key' !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(:mod:[^:]+:[0-9a-f-]{36})?$'
          OR l->>'key'=l->>'id')
      OR (SELECT count(DISTINCT l->>'key') FROM jsonb_array_elements(p_lines) l)<>jsonb_array_length(p_lines)
      THEN RETURN decision; END IF;
    BEGIN
      SELECT * INTO STRICT o FROM public.sale_orders WHERE site_id=p_site_id AND created_by_user_id=p_actor_id
        AND created_at BETWEEN a.created_at AND a.updated_at FOR UPDATE;
    EXCEPTION WHEN no_data_found OR too_many_rows THEN RETURN decision;
    END;
    IF o.origin_location_id IS DISTINCT FROM p_location_id OR jsonb_typeof(o.items) IS DISTINCT FROM 'array'
      OR EXISTS (SELECT 1 FROM public.pos_checkout_attempts other WHERE other.site_id=p_site_id
        AND other.client_mutation_id<>p_mutation_id AND (other.order_id=o.id OR
          (other.actor_id=p_actor_id AND o.created_at BETWEEN other.created_at AND other.updated_at)))
      OR EXISTS (SELECT 1 FROM public.pos_client_mutations WHERE site_id=p_site_id AND order_id=o.id)
      THEN RETURN decision; END IF;
    IF (SELECT jsonb_agg(jsonb_build_object('key',i->'metadata'->>'client_line_key','id',i->'id',
        'quantity',i->'quantity') ORDER BY n) FROM jsonb_array_elements(o.items) WITH ORDINALITY items(i,n))
        IS DISTINCT FROM p_lines
      THEN RETURN decision; END IF;
  END IF;

  IF o.status IS DISTINCT FROM 'cancelled' OR (o.updated_at>=a.updated_at) IS NOT TRUE THEN RETURN decision; END IF;
  SELECT * INTO s FROM public.sales WHERE site_id=p_site_id AND id=o.sale_id FOR UPDATE;
  IF NOT FOUND OR s.source IS DISTINCT FROM 'pos' OR s.status IS DISTINCT FROM 'pending'
    OR s.payments IS DISTINCT FROM '[]'::jsonb OR (s.amount_due=s.amount AND s.amount=o.total AND o.total>0) IS NOT TRUE
    OR EXISTS (SELECT 1 FROM public.pos_register_receipts WHERE sale_id=s.id)
    OR EXISTS (SELECT 1 FROM public.pos_register_receipts r JOIN jsonb_array_elements(p_payments) p
        ON r.id=(p->>'paymentId')::uuid)
    OR EXISTS (SELECT 1 FROM public.pos_client_mutations WHERE site_id=p_site_id AND client_mutation_id::text=p_mutation_id)
    THEN RETURN decision; END IF;

  -- Keep the server order link, including on a lost-response retry. A cancelled
  -- order must never look like a rejected, never-created replacement cart.
  UPDATE public.pos_checkout_attempts SET state='rejected',owner_token=gen_random_uuid(),order_id=o.id,
    cancelled_at=clock_timestamp(),cancelled_by=p_actor_id,cancelled_reason=p_reason,updated_at=clock_timestamp()
    WHERE site_id=p_site_id AND client_mutation_id=p_mutation_id;
  RETURN jsonb_build_object('state','rejected','orderId',o.id,'saleId',NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.pos_checkout_cancel_reviewed(uuid,text,uuid,text,uuid,text,uuid,uuid,jsonb,boolean,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_checkout_cancel_reviewed(uuid,text,uuid,text,uuid,text,uuid,uuid,jsonb,boolean,jsonb)
  TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;