BEGIN;
SET LOCAL lock_timeout = '5s';

-- Dated gross earnings in the employer's currency. Neither attendance nor a bank payment.
CREATE TABLE attendance_private.pay_earnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL, employee_id uuid NOT NULL,
  contract_id uuid NOT NULL REFERENCES attendance_private.pay_contracts, request_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('bonus','commission')), day date NOT NULL CHECK(isfinite(day)),
  description text NOT NULL CHECK(length(btrim(description)) BETWEEN 1 AND 160),
  amount numeric NOT NULL CHECK(amount > 0 AND amount <= 10000000 AND scale(amount)<=2),
  actor uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(site_id,request_id),
  FOREIGN KEY(site_id,employee_id) REFERENCES public.attendance_employees(site_id,id)
);
CREATE INDEX pay_earnings_employee_day ON attendance_private.pay_earnings(site_id,employee_id,day DESC,id DESC);
CREATE INDEX pay_earnings_contract ON attendance_private.pay_earnings(contract_id,day);
CREATE INDEX pay_earnings_first_period ON attendance_private.pay_earnings(site_id,day);
ALTER TABLE attendance_private.pay_earnings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON attendance_private.pay_earnings FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER preserve_earning BEFORE UPDATE OR DELETE ON attendance_private.pay_earnings
  FOR EACH ROW EXECUTE FUNCTION attendance_private.pay_frozen();

CREATE FUNCTION public.payroll_add_earning(p_site uuid,p_employee uuid,p_request uuid,p_kind text,p_day date,p_description text,p_amount numeric)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prior attendance_private.pay_earnings; term uuid; saved uuid; z text;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  SELECT * INTO prior FROM attendance_private.pay_earnings WHERE site_id=p_site AND request_id=p_request;
  IF FOUND THEN
    IF (prior.employee_id,prior.kind,prior.day,prior.description,prior.amount,prior.actor)
      IS DISTINCT FROM (p_employee,p_kind,p_day,btrim(p_description),p_amount,auth.uid()) THEN
      RAISE EXCEPTION 'Conflicting payroll earning request';
    END IF;
    RETURN prior.id;
  END IF;
  SELECT zone INTO STRICT z FROM attendance_private.pay_calendars WHERE site_id=p_site;
  IF p_day IS NULL OR NOT isfinite(p_day) OR p_day<date '0001-01-01' OR p_day>(statement_timestamp() AT TIME ZONE z)::date
    OR p_day<attendance_private.pay_next_start(p_site) THEN RAISE EXCEPTION 'Date is not open for earnings'; END IF;
  SELECT id INTO STRICT term FROM attendance_private.pay_terms WHERE site_id=p_site AND employee_id=p_employee AND p_day BETWEEN starts AND ends;
  INSERT INTO attendance_private.pay_earnings(site_id,employee_id,contract_id,request_id,kind,day,description,amount,actor)
    VALUES(p_site,p_employee,term,p_request,p_kind,p_day,btrim(p_description),p_amount,auth.uid()) RETURNING id INTO saved;
  RETURN saved;
END $$;

CREATE FUNCTION public.payroll_employee_earnings(p_site uuid,p_employee uuid,p_offset integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'Invalid earnings page'; END IF;
  IF NOT EXISTS(SELECT FROM public.attendance_employees WHERE site_id=p_site AND id=p_employee) THEN RAISE EXCEPTION 'Employee unavailable'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY day DESC,id DESC),'[]') FROM (
    SELECT id,kind,day,description,amount FROM attendance_private.pay_earnings WHERE site_id=p_site AND employee_id=p_employee
    ORDER BY day DESC,id DESC LIMIT 26 OFFSET p_offset) q);
END $$;

-- The underlying calculation has already split the pay into effective contract lines.
-- Combine before percentage rounding, then use these exact totals for the revision, slip, AP and ledger.
CREATE OR REPLACE FUNCTION attendance_private.pay_period_supplements(s uuid,e uuid,d date,last_day date,statement jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE line jsonb; items jsonb; lines jsonb:='[]'; bonus numeric; g numeric; w numeric; k numeric;
  gross numeric:=0; held numeric:=0; contribution numeric:=0;
BEGIN
  IF NOT EXISTS(SELECT FROM attendance_private.pay_earnings WHERE site_id=s AND employee_id=e AND day BETWEEN d AND last_day) THEN RETURN statement; END IF;
  FOR line IN SELECT value FROM jsonb_array_elements(statement->'lines') LOOP
    SELECT sum(q.amount),jsonb_agg(to_jsonb(q) ORDER BY q.day,q.id) INTO bonus,items FROM (
      SELECT id,kind,day,description,amount FROM attendance_private.pay_earnings
      WHERE site_id=s AND employee_id=e AND contract_id=(line->'contract'->>'id')::uuid AND day BETWEEN d AND last_day) q;
    g:=(line->>'gross')::numeric+coalesce(bonus,0);
    w:=round(g*(line->'contract'->>'withholding_pct')::numeric/100,2);
    k:=round(g*(line->'contract'->>'contribution_pct')::numeric/100,2);
    IF items IS NOT NULL THEN line:=line||jsonb_build_object('earnings',items,'gross',g,'withholding',w,'contribution',k); END IF;
    lines:=lines||jsonb_build_array(line); gross:=gross+g; held:=held+w; contribution:=contribution+k;
  END LOOP;
  RETURN statement||jsonb_build_object('lines',lines,'gross',gross,'net',gross-held,'withholding',held,'contribution',contribution);
END $$;

-- Prevent an early contract end, a backdated termination or a first cutoff from silently discarding an earning.
CREATE FUNCTION attendance_private.guard_earning_dates() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_TABLE_NAME='pay_contract_ends' THEN
    IF EXISTS(SELECT FROM attendance_private.pay_earnings WHERE contract_id=NEW.contract_id AND day>NEW.ends) THEN
      RAISE EXCEPTION 'Contract end conflicts with a dated earning'; END IF;
  ELSIF TG_TABLE_NAME='attendance_employees' THEN
    IF NEW.last_employment_day IS NOT NULL AND EXISTS(SELECT FROM attendance_private.pay_earnings
      WHERE site_id=NEW.site_id AND employee_id=NEW.id AND day>NEW.last_employment_day) THEN
      RAISE EXCEPTION 'Employment end conflicts with a dated earning'; END IF;
  ELSIF NEW.state='closed' AND attendance_private.pay_next_start(NEW.site_id) IS NULL THEN
    IF EXISTS(SELECT FROM attendance_private.pay_earnings WHERE site_id=NEW.site_id AND day<NEW.period_start) THEN
      RAISE EXCEPTION 'First payroll period would skip a dated earning'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_earning_terms BEFORE INSERT ON attendance_private.pay_contract_ends
  FOR EACH ROW EXECUTE FUNCTION attendance_private.guard_earning_dates();
CREATE TRIGGER protect_earning_employment BEFORE UPDATE OF last_employment_day ON public.attendance_employees
  FOR EACH ROW EXECUTE FUNCTION attendance_private.guard_earning_dates();
CREATE TRIGGER protect_earning_first_close BEFORE INSERT OR UPDATE ON attendance_private.pay_runs
  FOR EACH ROW EXECUTE FUNCTION attendance_private.guard_earning_dates();
REVOKE ALL ON FUNCTION attendance_private.guard_earning_dates(),attendance_private.pay_period_supplements(uuid,uuid,date,date,jsonb),
  public.payroll_add_earning(uuid,uuid,uuid,text,date,text,numeric),public.payroll_employee_earnings(uuid,uuid,integer)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.payroll_add_earning(uuid,uuid,uuid,text,date,text,numeric),public.payroll_employee_earnings(uuid,uuid,integer) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;