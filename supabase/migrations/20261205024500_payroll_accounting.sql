BEGIN;
SET LOCAL lock_timeout='5s';
-- Core tables predate this repository. Do not replace a customized restriction.
-- Deparse the locally verified legacy expression on this PG version rather than
-- comparing whitespace, OIDs or serialized parse trees across versions.
CREATE TEMP TABLE payroll_legacy_source_check(source_type text CHECK(source_type IN ('sale','expense','purchase','opening','manual'))) ON COMMIT DROP;
LOCK TABLE public.journal_entries IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF (SELECT pg_get_expr(conbin,conrelid) FROM pg_constraint WHERE conrelid='public.journal_entries'::regclass
      AND conname='journal_entries_source_type_check' AND contype='c' AND convalidated AND NOT connoinherit)
    IS DISTINCT FROM (SELECT pg_get_expr(conbin,conrelid) FROM pg_constraint WHERE conrelid='pg_temp.payroll_legacy_source_check'::regclass AND contype='c')
  THEN RAISE EXCEPTION 'Unexpected journal source constraint; review before enabling payroll'; END IF;
END $$;
ALTER TABLE public.journal_entries DROP CONSTRAINT journal_entries_source_type_check;
ALTER TABLE public.journal_entries ADD CONSTRAINT journal_entries_source_type_check
  CHECK(source_type IN ('sale','expense','purchase','opening','manual','payroll')) NOT VALID; -- The verified predecessor already validated every historical row.

-- Only the private writer's source allowlist changes. Both general-purpose public
-- writers retain their narrower allowlists and grants. No role impersonation.
CREATE OR REPLACE FUNCTION public.accounting_save_journal_internal(
  p_site_id uuid, p_entry jsonb, p_lines jsonb, p_entry_id uuid,
  p_expected_hash text, p_check_version boolean, p_allow_source boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  existing public.journal_entries%ROWTYPE; entry_id uuid; source_kind text;
  source_id uuid; entry_key text; entry_currency text; entry_hash text; entry_day timestamptz;
  is_service boolean := coalesce(auth.role() = 'service_role', false); line jsonb;
BEGIN
  IF p_site_id IS NULL OR (NOT is_service AND (auth.uid() IS NULL OR NOT (
    public.user_can(p_site_id, 'insert') OR public.user_can(p_site_id, 'update')))) THEN
    RAISE EXCEPTION 'Accounting write is not authorized' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_entry) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid journal header' USING ERRCODE = '22023';
  END IF;
  source_kind := p_entry->>'source_type';
  source_id := (p_entry->>'source_id')::uuid;
  entry_key := p_entry->>'idempotency_key';
  entry_currency := p_entry->>'currency';
  entry_hash := p_entry->>'source_hash';
  IF source_kind IS NULL OR source_kind NOT IN ('manual','opening','sale','expense','purchase','payroll')
    OR (source_kind = 'payroll' AND NOT (p_allow_source IS TRUE AND NOT is_service
      AND public.attendance_is_admin(p_site_id) IS TRUE AND public.current_user_site_role(p_site_id) IS NOT DISTINCT FROM 'owner'))
    OR (source_kind IN ('sale','expense','purchase') AND NOT (p_allow_source AND is_service))
    OR (source_kind IN ('manual','opening') AND source_id IS NOT NULL)
    OR (source_kind IN ('sale','expense','purchase','payroll') AND source_id IS NULL) THEN
    RAISE EXCEPTION 'Invalid or unauthorized journal source' USING ERRCODE = '42501';
  END IF;
  IF entry_key IS NULL OR length(entry_key) NOT BETWEEN 1 AND 300
    OR (source_kind = 'manual' AND entry_key !~ '^manual:[0-9a-fA-F-]{36}$')
    OR (source_kind = 'opening' AND entry_key <> 'opening:' || p_site_id::text)
    OR entry_currency IS NULL OR entry_currency !~ '^[A-Z]{3}$'
    OR entry_hash IS NULL OR entry_hash !~ '^[0-9a-f]{64}$'
    OR coalesce(length(p_entry->>'memo'), 0) > 2000
    OR (p_entry ? 'site_id' AND p_entry->>'site_id' IS DISTINCT FROM p_site_id::text)
    OR (p_entry->>'entry_date') IS NULL
    OR (p_entry->>'entry_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T00:00:00([.]0{1,6})?Z$' THEN
    RAISE EXCEPTION 'Invalid journal header fields' USING ERRCODE = '22023';
  END IF;
  entry_day := (p_entry->>'entry_date')::timestamptz;
  IF NOT isfinite(entry_day) THEN
    RAISE EXCEPTION 'Invalid journal date' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('accounting:journal:' || p_site_id::text || ':' || entry_key, 0));
  IF p_entry_id IS NULL THEN
    SELECT * INTO existing FROM public.journal_entries
      WHERE site_id = p_site_id AND idempotency_key = entry_key FOR UPDATE;
  ELSE
    SELECT * INTO existing FROM public.journal_entries WHERE site_id = p_site_id AND id = p_entry_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Journal not found in this site' USING ERRCODE = 'P0002';
    END IF;
  END IF;
  IF NOT is_service AND NOT public.user_can(p_site_id, CASE WHEN existing.id IS NULL THEN 'insert' ELSE 'update' END) THEN
    RAISE EXCEPTION 'Accounting operation is not authorized' USING ERRCODE = '42501';
  END IF;
  IF existing.id IS NOT NULL AND (existing.source_type IS DISTINCT FROM source_kind
    OR existing.source_id IS DISTINCT FROM source_id OR existing.idempotency_key IS DISTINCT FROM entry_key) THEN
    RAISE EXCEPTION 'Journal identity is immutable' USING ERRCODE = '23514';
  END IF;
  IF existing.id IS NOT NULL AND source_kind IN ('manual','opening')
    AND existing.currency IS NOT NULL AND existing.currency <> entry_currency THEN
    RAISE EXCEPTION 'Existing journal currency cannot change; use a correcting entry' USING ERRCODE = '23514';
  END IF;
  IF (p_check_version AND existing.source_hash IS DISTINCT FROM p_expected_hash)
    OR (NOT is_service AND existing.id IS NOT NULL AND NOT coalesce(p_check_version, false)) THEN
    RAISE EXCEPTION 'Journal changed; reload before saving' USING ERRCODE = '40001';
  END IF;
  PERFORM public.accounting_validate_journal_lines(p_site_id, p_lines, existing.id, p_allow_source AND is_service);
  -- A hash alone is not proof of equal content. Check all persisted fields and the
  -- complete line multiset before skipping an idempotent replay.
  IF existing.id IS NOT NULL AND existing.source_hash = entry_hash AND existing.entry_date = entry_day
    AND existing.memo IS NOT DISTINCT FROM (p_entry->>'memo') AND existing.currency = entry_currency
    AND existing.status = 'posted' AND NOT EXISTS (
      (SELECT to_jsonb(l) - ARRAY['id','entry_id','created_at','updated_at'] FROM public.journal_lines l
        WHERE l.entry_id = existing.id EXCEPT ALL
       SELECT jsonb_build_object('account_code', j->>'account_code', 'debit', (j->>'debit')::numeric,
         'credit', (j->>'credit')::numeric, 'location_id', j->'location_id', 'lead_id', j->'lead_id',
         'campaign_id', j->'campaign_id', 'segment_id', j->'segment_id', 'catalog_item_id', j->'catalog_item_id',
         'catalog_category_id', j->'catalog_category_id', 'company_id', j->'company_id') FROM jsonb_array_elements(p_lines) j)
      UNION ALL
      (SELECT jsonb_build_object('account_code', j->>'account_code', 'debit', (j->>'debit')::numeric,
         'credit', (j->>'credit')::numeric, 'location_id', j->'location_id', 'lead_id', j->'lead_id',
         'campaign_id', j->'campaign_id', 'segment_id', j->'segment_id', 'catalog_item_id', j->'catalog_item_id',
         'catalog_category_id', j->'catalog_category_id', 'company_id', j->'company_id') FROM jsonb_array_elements(p_lines) j
       EXCEPT ALL SELECT to_jsonb(l) - ARRAY['id','entry_id','created_at','updated_at'] FROM public.journal_lines l
        WHERE l.entry_id = existing.id)
    ) THEN RETURN existing.id;
  END IF;
  IF existing.id IS NULL THEN
    INSERT INTO public.journal_entries(site_id, entry_date, memo, source_type, source_id,
      idempotency_key, source_hash, currency, status)
    VALUES (p_site_id, entry_day, p_entry->>'memo', source_kind, source_id, entry_key, entry_hash, entry_currency, 'posted')
    RETURNING id INTO entry_id;
  ELSE
    entry_id := existing.id;
    UPDATE public.journal_entries SET entry_date = entry_day, memo = p_entry->>'memo',
      source_hash = entry_hash, currency = entry_currency, status = 'posted', updated_at = clock_timestamp()
      WHERE id = entry_id AND site_id = p_site_id;
    DELETE FROM public.journal_lines WHERE journal_lines.entry_id = existing.id;
  END IF;
  FOR line IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
    INSERT INTO public.journal_lines(entry_id, account_code, debit, credit, location_id, lead_id,
      campaign_id, segment_id, catalog_item_id, catalog_category_id, company_id)
    VALUES (entry_id, line->>'account_code', (line->>'debit')::numeric, (line->>'credit')::numeric,
      (line->>'location_id')::uuid, (line->>'lead_id')::uuid, (line->>'campaign_id')::uuid,
      (line->>'segment_id')::uuid, (line->>'catalog_item_id')::uuid, (line->>'catalog_category_id')::uuid,
      (line->>'company_id')::uuid);
  END LOOP;
  RETURN entry_id;
END;
$$;
REVOKE ALL ON FUNCTION public.accounting_save_journal_internal(uuid, jsonb, jsonb, uuid, text, boolean, boolean)
  FROM PUBLIC, anon, authenticated, service_role;

-- Mapping changes apply to new accruals only. A settlement must clear the
-- liabilities actually credited, not whatever is currently configured.
CREATE TABLE attendance_private.pay_accounting_control (
  site_id uuid PRIMARY KEY REFERENCES public.sites, mapping jsonb, locked_through date
);
CREATE TABLE attendance_private.pay_accruals (
  run_id uuid PRIMARY KEY, site_id uuid NOT NULL, mapping jsonb NOT NULL,
  entry_id uuid UNIQUE REFERENCES public.journal_entries, posted_by uuid NOT NULL,
  FOREIGN KEY(site_id,run_id) REFERENCES attendance_private.pay_runs(site_id,id)
);
CREATE TABLE attendance_private.pay_settlement_links (
  remittance_id uuid PRIMARY KEY REFERENCES attendance_private.pay_remittances,
  entry_id uuid NOT NULL REFERENCES public.journal_entries, posted_by uuid NOT NULL
);
ALTER TABLE attendance_private.pay_accounting_control ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_private.pay_accruals ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_private.pay_settlement_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON attendance_private.pay_accounting_control,attendance_private.pay_accruals,
  attendance_private.pay_settlement_links FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION attendance_private.pay_accounting_lock(s uuid) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  PERFORM attendance_private.pay_lock(s);
  IF auth.role() IS DISTINCT FROM 'authenticated' OR NOT EXISTS (SELECT FROM auth.users
    WHERE id=auth.uid() AND deleted_at IS NULL AND is_anonymous IS FALSE) OR public.user_can(s,'insert') IS NOT TRUE THEN RAISE EXCEPTION 'Accounting access required'; END IF;
END $$;

CREATE FUNCTION attendance_private.validate_pay_accounts(s uuid,m jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE role_name text; expected_type text;
BEGIN
  IF jsonb_typeof(m) IS DISTINCT FROM 'object' OR NOT m ?& ARRAY['gross','employer','wages','withholding','contribution','cash'] THEN
    RAISE EXCEPTION 'Six payroll accounts required';
  END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(m)) <> 6 OR
     (SELECT count(DISTINCT value) FROM jsonb_each_text(m)) <> 6 THEN RAISE EXCEPTION 'Distinct payroll accounts required'; END IF;
  FOR role_name,expected_type IN SELECT * FROM (VALUES ('gross','expense'),('employer','expense'),
    ('wages','liability'),('withholding','liability'),('contribution','liability'),('cash','asset')) required LOOP
    PERFORM 1 FROM public.accounting_accounts WHERE site_id=s AND active AND type=expected_type AND code=m->>role_name
      AND jsonb_typeof(m->role_name)='string' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Active payroll account with matching classification required'; END IF;
  END LOOP;
END $$;

CREATE FUNCTION public.payroll_accounting_settings(p_site uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c attendance_private.pay_accounting_control;
BEGIN
  PERFORM attendance_private.pay_accounting_lock(p_site);
  SELECT * INTO c FROM attendance_private.pay_accounting_control WHERE site_id=p_site;
  RETURN jsonb_build_object('mapping',c.mapping,'lockedThrough',c.locked_through);
END $$;
-- Picker contains closed periods and aggregate control totals only. Never fetch
-- statements just to choose a source for posting.
CREATE FUNCTION public.payroll_accounting_runs(p_site uuid,p_offset integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM attendance_private.pay_accounting_lock(p_site);
  IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'Invalid page'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.period DESC),'[]') FROM
    (SELECT id,period_start AS period,currency,snapshot->'gross' AS gross FROM attendance_private.pay_runs
      WHERE site_id=p_site AND state='closed' ORDER BY period_start DESC LIMIT 25 OFFSET p_offset) q);
END $$;
CREATE FUNCTION public.payroll_configure_accounts(p_site uuid,p_mapping jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM attendance_private.pay_accounting_lock(p_site);
  PERFORM attendance_private.validate_pay_accounts(p_site,p_mapping);
  INSERT INTO attendance_private.pay_accounting_control(site_id,mapping) VALUES(p_site,p_mapping)
    ON CONFLICT(site_id) DO UPDATE SET mapping=excluded.mapping;
END $$;
CREATE FUNCTION public.payroll_lock_period(p_site uuid,p_through date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM attendance_private.pay_accounting_lock(p_site);
  IF p_through IS NULL OR NOT isfinite(p_through) OR p_through>current_date THEN RAISE EXCEPTION 'Invalid payroll lock date'; END IF;
  INSERT INTO attendance_private.pay_accounting_control AS c(site_id,locked_through) VALUES(p_site,p_through)
    ON CONFLICT(site_id) DO UPDATE SET locked_through=excluded.locked_through
    WHERE c.locked_through IS NULL OR c.locked_through<=excluded.locked_through;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payroll lock cannot move backwards'; END IF;
END $$;

-- Construct only aggregate, dimensionless journals. Shared writer checks the
-- complete header, active chart, exact balanced amounts, identity and version.
CREATE FUNCTION attendance_private.pay_emit(s uuid,r uuid,ccy text,d date,locked date,k text,memo text,lines jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path='' AS $$
DECLARE header jsonb;
BEGIN
  IF d<=locked THEN RAISE EXCEPTION 'Payroll accounting period is locked'; END IF;
  header:=jsonb_build_object('entry_date',to_char(d,'YYYY-MM-DD')||'T00:00:00Z','source_type','payroll','source_id',r,
    'currency',ccy,'memo',memo,'idempotency_key','payroll:'||r||':'||k);
  RETURN public.accounting_save_journal_internal(s,header||jsonb_build_object('source_hash',
    encode(sha256(convert_to(jsonb_build_array(header,lines)::text,'UTF8')),'hex')),lines,NULL,NULL,false,true);
END $$;

CREATE FUNCTION public.payroll_post_journals(p_site uuid,p_run uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c attendance_private.pay_accounting_control; a attendance_private.pay_accruals; r record;
  batch record; lines jsonb; entry uuid; settlements jsonb;
BEGIN
  -- Same site row lock as closure and evidence recording, also held by control changes.
  PERFORM attendance_private.pay_accounting_lock(p_site);
  SELECT period_start+6 AS earned_on,currency,(snapshot->>'gross')::numeric AS gross,
    (snapshot->>'net')::numeric AS net,(snapshot->>'withholding')::numeric AS withheld,
    (snapshot->>'contribution')::numeric AS contribution INTO STRICT r
    FROM attendance_private.pay_runs WHERE site_id=p_site AND id=p_run AND state='closed';
  SELECT * INTO c FROM attendance_private.pay_accounting_control WHERE site_id=p_site;
  SELECT * INTO a FROM attendance_private.pay_accruals WHERE run_id=p_run AND site_id=p_site;
  IF NOT FOUND THEN
    PERFORM attendance_private.validate_pay_accounts(p_site,c.mapping);
    IF r.gross IS NULL OR r.net IS NULL OR r.withheld IS NULL OR r.contribution IS NULL OR
      least(r.net,r.withheld,r.contribution)<0 OR r.net+r.withheld<>r.gross THEN RAISE EXCEPTION 'Invalid payroll totals'; END IF;
    SELECT jsonb_agg(jsonb_build_object('account_code',c.mapping->>role,'debit',dr,'credit',cr) ORDER BY role) INTO lines
      FROM (VALUES ('gross',r.gross,0),('employer',r.contribution,0),('wages',0,r.net),
        ('withholding',0,r.withheld),('contribution',0,r.contribution)) v(role,dr,cr) WHERE dr+cr>0;
    -- A genuinely zero run has no accounting entry (never invent a balancing amount).
    IF lines IS NOT NULL THEN entry:=attendance_private.pay_emit(p_site,p_run,r.currency,r.earned_on,c.locked_through,
      'accrual','Payroll accrual',lines); END IF;
    INSERT INTO attendance_private.pay_accruals VALUES(p_run,p_site,c.mapping,entry,auth.uid()) RETURNING * INTO a;
  END IF;

  -- One incremental settlement per payment date per posting, even when several
  -- workers or liabilities are paid. Later evidence never rewrites booked lines.
  FOR batch IN SELECT m.paid_on,array_agg(m.id ORDER BY m.id) ids,
    coalesce(sum(m.amount) FILTER(WHERE m.kind='wages'),0) wages,
    coalesce(sum(m.amount) FILTER(WHERE m.kind='withholding'),0) withheld,
    coalesce(sum(m.amount) FILTER(WHERE m.kind='contribution'),0) contribution,sum(m.amount) total
    FROM attendance_private.pay_remittances m WHERE m.site_id=p_site AND m.run_id=p_run
      AND NOT EXISTS (SELECT FROM attendance_private.pay_settlement_links l WHERE l.remittance_id=m.id)
    GROUP BY m.paid_on ORDER BY m.paid_on LOOP
    PERFORM attendance_private.validate_pay_accounts(p_site,a.mapping);
    SELECT jsonb_agg(jsonb_build_object('account_code',a.mapping->>role,'debit',dr,'credit',cr) ORDER BY role) INTO lines
      FROM (VALUES ('wages',batch.wages,0),('withholding',batch.withheld,0),('contribution',batch.contribution,0),
        ('cash',0,batch.total)) v(role,dr,cr) WHERE dr+cr>0;
    entry:=attendance_private.pay_emit(p_site,p_run,r.currency,batch.paid_on,c.locked_through,
      'settlement:'||encode(sha256(convert_to(batch.ids::text,'UTF8')),'hex'),'Payroll settlement',lines);
    INSERT INTO attendance_private.pay_settlement_links SELECT id,entry,auth.uid() FROM unnest(batch.ids) AS id;
  END LOOP;
  SELECT coalesce(jsonb_agg(entry_id ORDER BY entry_id),'[]') INTO settlements FROM
    (SELECT DISTINCT l.entry_id FROM attendance_private.pay_settlement_links l JOIN attendance_private.pay_remittances m
      ON m.id=l.remittance_id WHERE m.site_id=p_site AND m.run_id=p_run) linked;
  RETURN jsonb_build_object('accrual',a.entry_id,'settlements',settlements);
END $$;
REVOKE ALL ON FUNCTION attendance_private.pay_accounting_lock(uuid),attendance_private.validate_pay_accounts(uuid,jsonb),
  attendance_private.pay_emit(uuid,uuid,text,date,date,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.payroll_post_journals(uuid,uuid),public.payroll_accounting_settings(uuid),public.payroll_accounting_runs(uuid,integer),
  public.payroll_lock_period(uuid,date),public.payroll_configure_accounts(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.payroll_post_journals(uuid,uuid),public.payroll_accounting_settings(uuid),public.payroll_accounting_runs(uuid,integer),
  public.payroll_lock_period(uuid,date),public.payroll_configure_accounts(uuid,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
