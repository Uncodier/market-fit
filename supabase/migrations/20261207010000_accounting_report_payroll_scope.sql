BEGIN;

-- Filter journal headers, not account codes: the payroll mapping can change and
-- ordinary transactions can use the very same expense, liability or cash account.
CREATE FUNCTION public.accounting_report_snapshot(
  p_site_id uuid, p_from timestamptz, p_to_exclusive timestamptz,
  p_currency text, p_include_opening boolean, p_source_type text
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE result jsonb; unknown_currency boolean; invalid_journal boolean;
BEGIN
  IF p_site_id IS NULL OR (auth.role() IS DISTINCT FROM 'service_role'
    AND (auth.uid() IS NULL OR public.user_can(p_site_id,'select') IS NOT TRUE)) THEN
    RAISE EXCEPTION 'Accounting report access denied' USING ERRCODE = '42501';
  END IF;
  IF p_to_exclusive IS NULL OR NOT isfinite(p_to_exclusive) OR p_currency IS NULL
    OR p_currency !~ '^[A-Z]{3}$' OR p_include_opening IS NULL
    OR (p_source_type IS NOT NULL AND p_source_type <> 'payroll')
    OR (p_from IS NOT NULL AND (NOT isfinite(p_from) OR p_from >= p_to_exclusive)) THEN
    RAISE EXCEPTION 'Invalid accounting report parameters' USING ERRCODE = '22023';
  END IF;

  WITH headers AS (
    SELECT e.id,e.currency FROM public.journal_entries e
    WHERE e.site_id=p_site_id AND e.status='posted'
      AND (p_source_type IS NULL OR e.source_type=p_source_type)
      AND (p_from IS NULL OR e.entry_date>=p_from) AND e.entry_date<p_to_exclusive
      AND (p_include_opening OR e.source_type<>'opening')
  ), lines AS (
    SELECT e.id AS entry_id,l.id,l.account_code,l.debit,l.credit
    FROM headers e LEFT JOIN public.journal_lines l ON l.entry_id=e.id WHERE e.currency=p_currency
  ), invalid AS (
    SELECT entry_id FROM lines GROUP BY entry_id
    HAVING count(id)<2 OR sum(debit) IS DISTINCT FROM sum(credit) OR coalesce(sum(debit),0)<=0
      OR bool_or(account_code IS NULL OR debit IS NULL OR credit IS NULL
        OR debit NOT BETWEEN 0 AND 1000000000000 OR credit NOT BETWEEN 0 AND 1000000000000
        OR debit<>trunc(debit,2) OR credit<>trunc(credit,2)
        OR NOT ((debit>0 AND credit=0) OR (credit>0 AND debit=0)))
  ), totals AS (
    SELECT account_code,sum(debit) AS debit,sum(credit) AS credit FROM lines
    WHERE account_code IS NOT NULL GROUP BY account_code
  ) SELECT EXISTS (SELECT FROM headers WHERE currency IS NULL OR currency !~ '^[A-Z]{3}$'),
      EXISTS (SELECT FROM invalid),
      coalesce((SELECT jsonb_object_agg(account_code,jsonb_build_object('debit',debit,'credit',credit)) FROM totals),'{}'::jsonb)
    INTO unknown_currency,invalid_journal,result;

  IF unknown_currency THEN RAISE EXCEPTION 'ACCOUNTING_UNKNOWN_CURRENCY'; END IF;
  IF invalid_journal THEN RAISE EXCEPTION 'ACCOUNTING_INVALID_JOURNAL'; END IF;
  RETURN result;
END;
$$;

-- Preserve callers using the original RPC signature; no default/ambiguous overload.
CREATE OR REPLACE FUNCTION public.accounting_report_snapshot(
  p_site_id uuid, p_from timestamptz, p_to_exclusive timestamptz,
  p_currency text, p_include_opening boolean
) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT public.accounting_report_snapshot($1,$2,$3,$4,$5,NULL::text);
$$;
REVOKE ALL ON FUNCTION public.accounting_report_snapshot(uuid,timestamptz,timestamptz,text,boolean,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.accounting_report_snapshot(uuid,timestamptz,timestamptz,text,boolean,text)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;