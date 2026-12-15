BEGIN;
SET LOCAL lock_timeout='5s';
CREATE SCHEMA hr_private;
REVOKE ALL ON SCHEMA hr_private FROM PUBLIC,anon,authenticated,service_role;

-- No implicit grantees, not even the site owner. Provision by reviewed operator procedure only.
CREATE TABLE hr_private.capabilities (
  site_id uuid NOT NULL REFERENCES public.sites, user_id uuid NOT NULL REFERENCES auth.users,
  capability text NOT NULL CHECK(capability IN ('define_fields','read_fields','write_fields','read_documents','write_documents','read_audit')),
  valid_until timestamptz NOT NULL CHECK(isfinite(valid_until)), approval_reference text NOT NULL CHECK(length(btrim(approval_reference)) BETWEEN 1 AND 120),
  PRIMARY KEY(site_id,user_id,capability)
);
CREATE TABLE hr_private.fields (
  site_id uuid NOT NULL REFERENCES public.sites, id uuid NOT NULL DEFAULT gen_random_uuid(),
  label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 80),
  purpose text NOT NULL CHECK(length(btrim(purpose)) BETWEEN 1 AND 200),
  kind text NOT NULL CHECK(kind IN ('text','number','date','boolean')),
  classification text NOT NULL DEFAULT 'private' CHECK(classification='private'),
  PRIMARY KEY(site_id,id), UNIQUE(site_id,label)
);
CREATE TABLE hr_private.field_values (
  site_id uuid NOT NULL, employee_id uuid NOT NULL, field_id uuid NOT NULL, value jsonb NOT NULL,
  PRIMARY KEY(site_id,employee_id,field_id), FOREIGN KEY(site_id,field_id) REFERENCES hr_private.fields,
  FOREIGN KEY(site_id,employee_id) REFERENCES public.attendance_employees(site_id,id)
);
-- Deliberately small atomic attachments. No Storage policy (including a legacy broad policy)
-- can grant access, mint a signed URL, or bypass the audited download boundary.
CREATE TABLE hr_private.documents (
  site_id uuid NOT NULL, employee_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK(kind IN ('contract','certificate','other')), label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 80),
  valid_from date, valid_until date, created_at timestamptz NOT NULL DEFAULT now(), pdf bytea NOT NULL CHECK(octet_length(pdf) BETWEEN 16 AND 524288),
  PRIMARY KEY(site_id,employee_id,id), FOREIGN KEY(site_id,employee_id) REFERENCES public.attendance_employees(site_id,id),
  CHECK(valid_from IS NULL OR valid_until IS NULL OR valid_from<=valid_until),
  CHECK(valid_from BETWEEN date '0001-01-01' AND date '9999-12-31'), CHECK(valid_until BETWEEN date '0001-01-01' AND date '9999-12-31')
);
CREATE TABLE hr_private.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, site_id uuid NOT NULL, employee_id uuid,
  actor_id uuid, operator_name text, event text NOT NULL, target_id uuid, detail text, happened_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX hr_audit_by_employee ON hr_private.audit(site_id,employee_id,id DESC);
CREATE FUNCTION hr_private.audit_grant() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE r hr_private.capabilities;
BEGIN
  IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'Revoke and regrant capabilities'; END IF;
  IF TG_OP='DELETE' THEN r:=OLD; ELSE r:=NEW; END IF;
  INSERT INTO hr_private.audit(site_id,operator_name,event,target_id,detail) VALUES(r.site_id,session_user,'grant_'||lower(TG_OP),r.user_id,
    concat_ws(' · ',r.capability,r.valid_until,r.approval_reference));
  RETURN r;
END $$;
CREATE TRIGGER hr_grant_audit BEFORE INSERT OR UPDATE OR DELETE ON hr_private.capabilities FOR EACH ROW EXECUTE FUNCTION hr_private.audit_grant();

CREATE FUNCTION hr_private.allowed(s uuid,e uuid) RETURNS text[] LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(array_agg(g.capability),ARRAY[]::text[]) FROM hr_private.capabilities g
  WHERE g.site_id=s AND g.user_id=auth.uid() AND g.valid_until>statement_timestamp()
    AND EXISTS(SELECT FROM auth.users u WHERE u.id=g.user_id AND u.deleted_at IS NULL AND u.is_anonymous IS FALSE AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp()))
    AND EXISTS(SELECT FROM public.attendance_employees WHERE site_id=s AND id=e)
    AND EXISTS(SELECT FROM public.sites WHERE id=s AND archived_at IS NULL)
    AND public.current_user_site_role(s) IS NOT NULL AND public.current_user_has_site_location_restrictions(s) IS FALSE
    AND NOT EXISTS(SELECT FROM public.site_members m WHERE m.site_id=s AND m.user_id=auth.uid() AND
      (m.restrict_to_assigned_only IS DISTINCT FROM false OR EXISTS(SELECT FROM public.site_member_location_restrictions r WHERE r.site_id=s AND r.site_member_id=m.id)))
$$;
CREATE FUNCTION hr_private.require_cap(s uuid,e uuid,cap text) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$ BEGIN
  IF NOT cap=ANY(hr_private.allowed(s,e)) THEN RAISE insufficient_privilege USING MESSAGE='Dossier unavailable'; END IF;
END $$;
CREATE FUNCTION hr_private.log(s uuid,e uuid,ev text,t uuid DEFAULT NULL) RETURNS void LANGUAGE sql SET search_path=pg_catalog,pg_temp AS $$
  INSERT INTO hr_private.audit(site_id,employee_id,actor_id,event,target_id) VALUES(s,e,auth.uid(),ev,t)
$$;
CREATE FUNCTION public.hr_dossier_open(p_site uuid,p_employee uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE caps text[]:=hr_private.allowed(p_site,p_employee); fields jsonb:='[]'; docs jsonb:='[]'; events jsonb:='[]';
BEGIN
  IF cardinality(caps)=0 THEN RAISE insufficient_privilege USING MESSAGE='Dossier unavailable'; END IF;
  IF caps && ARRAY['read_fields','write_fields','define_fields'] THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',f.id,'label',f.label,'purpose',f.purpose,'kind',f.kind,'value',v.value) ORDER BY f.label),'[]')
      INTO fields FROM hr_private.fields f LEFT JOIN hr_private.field_values v ON 'read_fields'=ANY(caps) AND v.site_id=f.site_id AND v.field_id=f.id AND v.employee_id=p_employee WHERE f.site_id=p_site;
    PERFORM hr_private.log(p_site,p_employee,CASE WHEN 'read_fields'=ANY(caps) THEN 'read_fields' ELSE 'read_definitions' END);
  END IF;
  IF 'read_documents'=ANY(caps) THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'kind',kind,'label',label,'from',valid_from,'until',valid_until) ORDER BY created_at DESC,id),'[]')
      INTO docs FROM hr_private.documents WHERE site_id=p_site AND employee_id=p_employee;
    PERFORM hr_private.log(p_site,p_employee,'list_documents');
  END IF;
  IF 'read_audit'=ANY(caps) THEN
    SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id DESC),'[]') INTO events FROM (SELECT id,event,actor_id,happened_at,target_id FROM hr_private.audit
      WHERE site_id=p_site AND employee_id=p_employee ORDER BY id DESC LIMIT 50) a;
    PERFORM hr_private.log(p_site,p_employee,'read_audit');
  END IF;
  PERFORM hr_private.log(p_site,p_employee,'open_dossier');
  RETURN jsonb_build_object('name',(SELECT display_name FROM public.attendance_employees WHERE site_id=p_site AND id=p_employee),
    'capabilities',caps,'fields',fields,'documents',docs,'events',events);
END $$;
CREATE FUNCTION public.hr_define_field(p_site uuid,p_employee uuid,p_label text,p_purpose text,p_kind text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE fid uuid;
BEGIN
  PERFORM hr_private.require_cap(p_site,p_employee,'define_fields');
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE serialization_failure; END IF;
  PERFORM 1 FROM public.sites WHERE id=p_site FOR UPDATE;
  IF (SELECT count(*) FROM hr_private.fields WHERE site_id=p_site)>=64 THEN RAISE EXCEPTION 'Site field limit reached'; END IF;
  INSERT INTO hr_private.fields(site_id,label,purpose,kind) VALUES(p_site,btrim(p_label),btrim(p_purpose),p_kind) RETURNING id INTO fid;
  PERFORM hr_private.log(p_site,NULL,'define_field',fid);
END $$;
CREATE FUNCTION public.hr_set_field(p_site uuid,p_employee uuid,p_field uuid,p_value jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE k text; v text:=p_value#>>'{}'; ok boolean;
BEGIN
  PERFORM hr_private.require_cap(p_site,p_employee,'write_fields');
  SELECT kind INTO STRICT k FROM hr_private.fields WHERE site_id=p_site AND id=p_field;
  IF p_value IS NULL OR p_value='null'::jsonb THEN
    DELETE FROM hr_private.field_values WHERE site_id=p_site AND employee_id=p_employee AND field_id=p_field;
    PERFORM hr_private.log(p_site,p_employee,'clear_field',p_field); RETURN;
  END IF;
  ok:=CASE k WHEN 'text' THEN jsonb_typeof(p_value)='string' AND length(btrim(v))>0 AND length(v)<=2000
    WHEN 'number' THEN jsonb_typeof(p_value)='number' AND v~'^-?[0-9]{1,9}([.][0-9]{1,6})?$' WHEN 'boolean' THEN jsonb_typeof(p_value)='boolean'
    WHEN 'date' THEN jsonb_typeof(p_value)='string' AND v~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' ELSE false END;
  IF NOT ok THEN RAISE EXCEPTION 'Invalid typed value'; END IF;
  IF k='date' THEN PERFORM v::date; END IF;
  INSERT INTO hr_private.field_values VALUES(p_site,p_employee,p_field,p_value) ON CONFLICT(site_id,employee_id,field_id) DO UPDATE SET value=excluded.value;
  PERFORM hr_private.log(p_site,p_employee,'set_field',p_field);
END $$;
CREATE FUNCTION public.hr_attach_pdf(p_site uuid,p_employee uuid,p_kind text,p_label text,p_from date,p_until date,p_pdf text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE bytes bytea; doc uuid;
BEGIN
  PERFORM hr_private.require_cap(p_site,p_employee,'write_documents');
  IF p_pdf IS NULL OR length(p_pdf)>699052 THEN RAISE EXCEPTION 'Invalid PDF size'; END IF;
  bytes:=decode(p_pdf,'base64');
  IF substring(bytes FROM 1 FOR 5)<>decode('255044462d','hex') OR position(decode('2525454f46','hex') IN substring(bytes FROM greatest(1,length(bytes)-31)))=0 THEN RAISE EXCEPTION 'Invalid PDF'; END IF;
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE serialization_failure; END IF;
  PERFORM 1 FROM public.attendance_employees WHERE site_id=p_site AND id=p_employee FOR UPDATE;
  IF (SELECT count(*) FROM hr_private.documents WHERE site_id=p_site AND employee_id=p_employee)>=20 THEN RAISE EXCEPTION 'Attachment limit reached'; END IF;
  INSERT INTO hr_private.documents(site_id,employee_id,kind,label,valid_from,valid_until,pdf) VALUES(p_site,p_employee,p_kind,btrim(p_label),p_from,p_until,bytes) RETURNING id INTO doc;
  PERFORM hr_private.log(p_site,p_employee,'attach_document',doc);
END $$;
CREATE FUNCTION public.hr_download_pdf(p_site uuid,p_employee uuid,p_document uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE encoded text;
BEGIN
  PERFORM hr_private.require_cap(p_site,p_employee,'read_documents');
  SELECT encode(pdf,'base64') INTO STRICT encoded FROM hr_private.documents WHERE site_id=p_site AND employee_id=p_employee AND id=p_document;
  PERFORM hr_private.log(p_site,p_employee,'download_document',p_document); RETURN encoded;
END $$;

ALTER TABLE hr_private.capabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_private.fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_private.field_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_private.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_private.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA hr_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA hr_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hr_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.hr_dossier_open(uuid,uuid), public.hr_define_field(uuid,uuid,text,text,text),
  public.hr_set_field(uuid,uuid,uuid,jsonb), public.hr_attach_pdf(uuid,uuid,text,text,date,date,text), public.hr_download_pdf(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hr_dossier_open(uuid,uuid), public.hr_define_field(uuid,uuid,text,text,text),
  public.hr_set_field(uuid,uuid,uuid,jsonb), public.hr_attach_pdf(uuid,uuid,text,text,date,date,text), public.hr_download_pdf(uuid,uuid,uuid) TO authenticated;
COMMIT;
