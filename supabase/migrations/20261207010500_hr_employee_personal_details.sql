BEGIN;
SET LOCAL lock_timeout = '5s';

-- Personnel contact details are not login credentials or directory data.
CREATE TABLE hr_private.employee_personal_details (
  site_id uuid NOT NULL, employee_id uuid NOT NULL,
  email text CHECK (length(email) <= 254 AND email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
  phone text CHECK (length(phone) <= 40),
  birth_date date CHECK (birth_date BETWEEN date '0001-01-01' AND date '9999-12-31'),
  address text CHECK (length(address) <= 500),
  emergency_name text CHECK (length(emergency_name) <= 160),
  emergency_phone text CHECK (length(emergency_phone) <= 40),
  PRIMARY KEY (site_id,employee_id), FOREIGN KEY (site_id,employee_id) REFERENCES public.attendance_employees(site_id,id)
);
ALTER TABLE hr_private.employee_personal_details ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE hr_private.employee_personal_details FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.hr_employee_personal_details(p_site uuid,p_employee uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE details jsonb;
BEGIN
  PERFORM hr_private.require_cap(p_site,p_employee,'read_fields');
  SELECT to_jsonb(d)-'site_id'-'employee_id' INTO details FROM hr_private.employee_personal_details d
    WHERE d.site_id=p_site AND d.employee_id=p_employee;
  PERFORM hr_private.log(p_site,p_employee,'read_personal_details');
  RETURN jsonb_build_object('details',coalesce(details,'{}'::jsonb),'canEdit','write_fields'=ANY(hr_private.allowed(p_site,p_employee)));
END $$;

CREATE FUNCTION public.hr_save_employee_personal_details(p_site uuid,p_employee uuid,p_email text,p_phone text,
  p_birth_date date,p_address text,p_emergency_name text,p_emergency_phone text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  PERFORM hr_private.require_cap(p_site,p_employee,'read_fields');
  PERFORM hr_private.require_cap(p_site,p_employee,'write_fields');
  IF p_birth_date > current_date THEN RAISE EXCEPTION 'Invalid birth date'; END IF;
  INSERT INTO hr_private.employee_personal_details VALUES(p_site,p_employee,nullif(btrim(p_email),''),nullif(btrim(p_phone),''),
    p_birth_date,nullif(btrim(p_address),''),nullif(btrim(p_emergency_name),''),nullif(btrim(p_emergency_phone),''))
  ON CONFLICT (site_id,employee_id) DO UPDATE SET email=excluded.email,phone=excluded.phone,birth_date=excluded.birth_date,
    address=excluded.address,emergency_name=excluded.emergency_name,emergency_phone=excluded.emergency_phone;
  PERFORM hr_private.log(p_site,p_employee,'save_personal_details');
END $$;

REVOKE ALL ON FUNCTION public.hr_employee_personal_details(uuid,uuid),
  public.hr_save_employee_personal_details(uuid,uuid,text,text,date,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hr_employee_personal_details(uuid,uuid),
  public.hr_save_employee_personal_details(uuid,uuid,text,text,date,text,text,text) TO authenticated;
COMMIT;