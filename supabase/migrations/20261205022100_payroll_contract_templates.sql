BEGIN;
-- A template is a named, immutable version of previously reviewed contract terms.
-- Each assignment still owns its dates and rate. Reusing a template never edits prior payroll.
CREATE TABLE attendance_private.pay_templates(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),site_id uuid NOT NULL REFERENCES attendance_private.pay_calendars,
  label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 80),source_contract uuid NOT NULL REFERENCES attendance_private.pay_contracts,
  actor uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(site_id,label)
);
CREATE TABLE attendance_private.pay_template_assignments(
  contract_id uuid PRIMARY KEY REFERENCES attendance_private.pay_contracts,template_id uuid NOT NULL REFERENCES attendance_private.pay_templates
);
ALTER TABLE attendance_private.pay_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_private.pay_template_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON attendance_private.pay_templates,attendance_private.pay_template_assignments FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.payroll_template_save(p_site uuid,p_contract uuid,p_label text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v uuid;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  INSERT INTO attendance_private.pay_templates(site_id,label,source_contract,actor)
    SELECT p_site,btrim(p_label),c.id,auth.uid() FROM attendance_private.pay_contracts c WHERE c.site_id=p_site AND c.id=p_contract RETURNING id INTO STRICT v;
  RETURN v;
END $$;
CREATE FUNCTION public.payroll_templates(p_site uuid,p_offset integer DEFAULT 0) RETURNS TABLE(id uuid,label text,basis text,contract_type text,multiplier numeric,
 daily integer,weekly integer,daily_cap integer,weekly_cap integer,withholding_pct numeric,contribution_pct numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$ BEGIN
  IF public.attendance_is_admin(p_site) IS NOT TRUE OR public.current_user_site_role(p_site) IS DISTINCT FROM 'owner' OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Payroll owner required'; END IF;
  RETURN QUERY SELECT t.id,t.label,c.basis,c.contract_type,c.multiplier,c.daily,c.weekly,c.daily_cap,c.weekly_cap,c.withholding_pct,c.contribution_pct
    FROM attendance_private.pay_templates t JOIN attendance_private.pay_contracts c ON c.site_id=t.site_id AND c.id=t.source_contract
    WHERE t.site_id=p_site ORDER BY t.label,t.id LIMIT 50 OFFSET p_offset;
END $$;
CREATE FUNCTION public.payroll_template_assign(p_site uuid,p_template uuid,p_employee uuid,p_starts date,p_ends date,p_rate numeric,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c attendance_private.pay_contracts;v uuid;
BEGIN
  PERFORM attendance_private.pay_lock(p_site);
  SELECT src.* INTO STRICT c FROM attendance_private.pay_templates t JOIN attendance_private.pay_contracts src ON src.site_id=t.site_id AND src.id=t.source_contract
    WHERE t.site_id=p_site AND t.id=p_template;
  v:=public.payroll_assign(p_site,p_employee,p_starts,p_ends,c.basis,p_rate,c.multiplier,c.daily,c.weekly,c.daily_cap,c.weekly_cap,c.withholding_pct,c.contribution_pct,p_reason,c.contract_type);
  INSERT INTO attendance_private.pay_template_assignments VALUES(v,p_template);
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.payroll_template_save(uuid,uuid,text),public.payroll_templates(uuid,integer),public.payroll_template_assign(uuid,uuid,uuid,date,date,numeric,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.payroll_template_save(uuid,uuid,text),public.payroll_templates(uuid,integer),public.payroll_template_assign(uuid,uuid,uuid,date,date,numeric,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;