BEGIN;

-- NULL means this transaction is not an AP source. Never infer debt from
-- accounting_state, company attribution, a mirrored cost or a historical expense.
ALTER TABLE public.transactions
  ADD COLUMN payable_vendor_company_id uuid REFERENCES public.companies(id) ON DELETE RESTRICT,
  ADD COLUMN payable_due_date date,
  ADD COLUMN payable_amount_due numeric,
  ADD COLUMN payable_payments jsonb,
  ADD CONSTRAINT expense_payable_shape CHECK (
    CASE WHEN payable_vendor_company_id IS NULL THEN
      payable_due_date IS NULL AND payable_amount_due IS NULL AND payable_payments IS NULL
    ELSE
      company_id IS NOT DISTINCT FROM payable_vendor_company_id
      AND sale_order_id IS NULL AND command_id IS NULL AND segment_id IS NULL
      AND type IS NOT NULL AND type IN ('fixed','variable')
      AND amount IS NOT NULL AND amount > 0 AND amount <= 1000000000000 AND amount = trunc(amount,2)
      AND payable_amount_due IS NOT NULL AND payable_amount_due BETWEEN 0 AND amount
      AND payable_amount_due = trunc(payable_amount_due,2)
      AND currency IS NOT NULL AND currency IN ('USD','EUR','MXN','GBP','CAD','AUD','JPY','BRL','COP','CLP','ARS')
      AND category IS NOT NULL AND length(btrim(category)) BETWEEN 1 AND 128
      AND coalesce(length(description),0) <= 1800
      AND date IS NOT NULL AND date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'
      AND (payable_due_date IS NULL OR payable_due_date BETWEEN date AND DATE '9999-12-31')
      AND jsonb_typeof(payable_payments) IS NOT DISTINCT FROM 'array'
    END);

CREATE INDEX transactions_open_expense_payables ON public.transactions(site_id,id)
  WHERE payable_vendor_company_id IS NOT NULL AND payable_amount_due > 0;

-- Older permissive transaction policies are not a capability check. Preserve
-- all existing restrictive location/tenant rules; narrow the new source only.
CREATE POLICY expense_payable_read ON public.transactions AS RESTRICTIVE FOR SELECT TO authenticated
  USING (payable_vendor_company_id IS NULL OR public.user_can(site_id,'select'));
CREATE POLICY expense_payable_no_anonymous ON public.transactions AS RESTRICTIVE TO anon
  USING (payable_vendor_company_id IS NULL) WITH CHECK (payable_vendor_company_id IS NULL);
REVOKE TRUNCATE, TRIGGER ON public.transactions FROM PUBLIC, anon, authenticated;

-- Enforce the same contract for direct table writes and legacy edit/delete
-- paths. Only an initial, unpaid standalone expense can originate a payable.
CREATE FUNCTION public.guard_expense_payable() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  actor uuid := auth.uid(); payment jsonb; payment_id uuid; paid numeric;
  day date := (statement_timestamp() AT TIME ZONE 'UTC')::date; ref record;
  visible boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.payable_vendor_company_id IS NOT NULL THEN
      RAISE EXCEPTION 'Payable expenses must be retained for audit' USING ERRCODE='23503';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.payable_vendor_company_id IS DISTINCT FROM NEW.payable_vendor_company_id THEN
    RAISE EXCEPTION 'Existing transactions cannot change payable designation' USING ERRCODE='23514';
  END IF;
  IF NEW.payable_vendor_company_id IS NULL THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' THEN
    IF actor IS NULL OR NEW.user_id IS DISTINCT FROM actor OR public.user_can(NEW.site_id,'insert') IS NOT TRUE
      OR NOT EXISTS (SELECT FROM public.companies WHERE id=NEW.payable_vendor_company_id) THEN
      RAISE EXCEPTION 'Not authorized to create this payable expense' USING ERRCODE='42501';
    END IF;
    IF NEW.accounting_state IS DISTINCT FROM 'pending' OR NEW.payable_amount_due IS DISTINCT FROM NEW.amount
      OR NEW.payable_payments IS DISTINCT FROM '[]'::jsonb THEN
      RAISE EXCEPTION 'A new payable expense must be pending and unpaid' USING ERRCODE='23514';
    END IF;
    FOR ref IN SELECT * FROM (VALUES ('campaigns',NEW.campaign_id),('locations',NEW.location_id),
      ('leads',NEW.lead_id),('catalog_items',NEW.catalog_item_id),('catalog_categories',NEW.catalog_category_id)) r(tbl,id)
      WHERE id IS NOT NULL LOOP
      EXECUTE format('SELECT EXISTS (SELECT FROM public.%I WHERE id=$1 AND site_id=$2)',ref.tbl)
        INTO visible USING ref.id, NEW.site_id;
      IF NOT visible THEN RAISE EXCEPTION 'Expense attribution unavailable in this site' USING ERRCODE='42501'; END IF;
    END LOOP;
    RETURN NEW;
  END IF;

  IF (to_jsonb(OLD) - ARRAY['updated_at','accounting_state','payable_amount_due','payable_payments'])
    IS DISTINCT FROM (to_jsonb(NEW) - ARRAY['updated_at','accounting_state','payable_amount_due','payable_payments']) THEN
    RAISE EXCEPTION 'Payable expense details are immutable' USING ERRCODE='23514';
  END IF;
  IF NEW.payable_payments IS NOT DISTINCT FROM OLD.payable_payments THEN
    IF NEW.payable_amount_due IS DISTINCT FROM OLD.payable_amount_due THEN
      RAISE EXCEPTION 'Outstanding balance is derived from payments' USING ERRCODE='23514';
    END IF;
    IF current_user IN ('authenticated','anon') AND NEW.accounting_state IS DISTINCT FROM OLD.accounting_state THEN
      RAISE EXCEPTION 'Use the accounting workflow to change posting state' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  IF actor IS NULL OR public.user_can(OLD.site_id,'update') IS NOT TRUE THEN
    RAISE EXCEPTION 'Not authorized to settle this expense' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(NEW.payable_payments) IS DISTINCT FROM 'array'
    OR jsonb_array_length(NEW.payable_payments) <> jsonb_array_length(OLD.payable_payments)+1
    OR (NEW.payable_payments - (-1)) IS DISTINCT FROM OLD.payable_payments THEN
    RAISE EXCEPTION 'Payments are append-only' USING ERRCODE='23514';
  END IF;
  payment := NEW.payable_payments->-1;
  payment_id := (payment->>'id')::uuid;
  paid := (payment->>'amount')::numeric;
  IF payment_id IS NULL OR jsonb_typeof(payment->'amount') IS DISTINCT FROM 'number'
    OR paid <= 0 OR paid > OLD.payable_amount_due OR paid <> trunc(paid,2) OR day < OLD.date
    OR EXISTS (SELECT FROM jsonb_array_elements(OLD.payable_payments) p WHERE p->>'id'=payment_id::text) THEN
    RAISE EXCEPTION 'Invalid or duplicate expense payment' USING ERRCODE='23514';
  END IF;
  NEW.payable_payments := OLD.payable_payments || jsonb_build_array(jsonb_build_object(
    'id',payment_id,'date',day,'amount',paid,'currency',OLD.currency,'recorded_by',actor));
  NEW.payable_amount_due := OLD.payable_amount_due - paid;
  NEW.accounting_state := CASE WHEN OLD.accounting_state='unpublished' THEN 'unpublished' ELSE 'pending' END;
  -- accounting_transactions_freshness runs on every update. Do not let an
  -- in-flight posting from before the receipt replace the updated journal.
  NEW.updated_at := greatest(clock_timestamp(),OLD.updated_at + interval '1 microsecond');
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_expense_payable() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER zz_expense_payable_guard BEFORE INSERT OR UPDATE OR DELETE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_expense_payable();

-- The creation request UUID is the new transaction's primary key, not the ID
-- of an existing expense to designate. A collision must match the entire intent.
CREATE FUNCTION public.create_expense_payable(
  p_site_id uuid, p_request_id uuid, p_vendor_id uuid, p_type text, p_amount numeric,
  p_currency text, p_category text, p_date date, p_due_date date DEFAULT NULL,
  p_description text DEFAULT NULL, p_campaign_id uuid DEFAULT NULL, p_location_id uuid DEFAULT NULL,
  p_lead_id uuid DEFAULT NULL, p_catalog_item_id uuid DEFAULT NULL, p_catalog_category_id uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE existing public.transactions%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR public.user_can(p_site_id,'insert') IS NOT TRUE THEN
    RAISE EXCEPTION 'Not authorized to create this payable expense' USING ERRCODE='42501';
  END IF;
  IF p_request_id IS NULL OR p_site_id IS NULL OR p_vendor_id IS NULL THEN
    RAISE EXCEPTION 'Missing payable identity' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.transactions(id, site_id, user_id, type, amount, currency, category, date, description,
    campaign_id, location_id, lead_id, catalog_item_id, catalog_category_id, accounting_state, company_id,
    payable_vendor_company_id, payable_due_date, payable_amount_due, payable_payments)
  VALUES(p_request_id, p_site_id, auth.uid(), p_type, p_amount, p_currency, p_category, p_date, p_description,
    p_campaign_id, p_location_id, p_lead_id, p_catalog_item_id, p_catalog_category_id, 'pending',p_vendor_id,
    p_vendor_id, p_due_date,p_amount,'[]'::jsonb) ON CONFLICT(id) DO NOTHING;
  IF NOT FOUND THEN
    SELECT * INTO existing FROM public.transactions WHERE site_id=p_site_id AND id=p_request_id;
    IF NOT FOUND OR (existing.user_id, existing.payable_vendor_company_id,existing.type,existing.amount,
      existing.currency,existing.category,existing.date,existing.payable_due_date,existing.description,
      existing.campaign_id,existing.location_id,existing.lead_id,existing.catalog_item_id,existing.catalog_category_id)
      IS DISTINCT FROM (auth.uid(),p_vendor_id,p_type,p_amount,p_currency,p_category,p_date,p_due_date,p_description,
        p_campaign_id,p_location_id,p_lead_id,p_catalog_item_id,p_catalog_category_id) THEN
      RAISE EXCEPTION 'Expense request conflicts with an existing record' USING ERRCODE='23505';
    END IF;
  END IF;
  RETURN p_request_id;
END;
$$;

CREATE FUNCTION public.settle_expense_payable(p_site_id uuid,p_transaction_id uuid,p_request_id uuid,p_amount numeric)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE tx public.transactions%ROWTYPE; receipt jsonb;
BEGIN
  IF auth.uid() IS NULL OR public.user_can(p_site_id,'update') IS NOT TRUE THEN
    RAISE EXCEPTION 'Not authorized to settle this expense' USING ERRCODE='42501';
  END IF;
  IF p_request_id IS NULL OR p_amount IS NULL OR p_amount <= 0 OR p_amount > 1000000000000 OR p_amount <> trunc(p_amount,2) THEN
    RAISE EXCEPTION 'Invalid expense payment' USING ERRCODE='22023';
  END IF;
  SELECT * INTO tx FROM public.transactions WHERE site_id=p_site_id AND id=p_transaction_id
    AND payable_vendor_company_id IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payable expense unavailable' USING ERRCODE='P0002'; END IF;
  SELECT p INTO receipt FROM jsonb_array_elements(tx.payable_payments) p WHERE p->>'id'=p_request_id::text;
  IF FOUND THEN
    IF (receipt->>'amount')::numeric <> p_amount OR receipt->>'recorded_by' <> auth.uid()::text THEN
      RAISE EXCEPTION 'Payment request conflicts with an existing receipt' USING ERRCODE='23505';
    END IF;
    RETURN tx.accounting_state;
  END IF;
  UPDATE public.transactions SET payable_payments=payable_payments || jsonb_build_array(
    jsonb_build_object('id',p_request_id,'amount',p_amount))
    WHERE site_id=p_site_id AND id=p_transaction_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payable expense unavailable' USING ERRCODE='P0002'; END IF;
  RETURN tx.accounting_state;
END;
$$;
REVOKE ALL ON FUNCTION public.create_expense_payable(uuid,uuid,uuid,text,numeric,text,text,date,date,text,uuid,uuid,uuid,uuid,uuid),
  public.settle_expense_payable(uuid,uuid,uuid,numeric) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.create_expense_payable(uuid,uuid,uuid,text,numeric,text,text,date,date,text,uuid,uuid,uuid,uuid,uuid),
  public.settle_expense_payable(uuid,uuid,uuid,numeric) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
