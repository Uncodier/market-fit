BEGIN;
SET LOCAL lock_timeout='5s';
CREATE SCHEMA recruitment_private;
REVOKE ALL ON SCHEMA recruitment_private FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE recruitment_private.portals (
  site_id uuid PRIMARY KEY REFERENCES public.sites, slug text NOT NULL UNIQUE CHECK(slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120), about text NOT NULL CHECK(length(trim(about)) BETWEEN 1 AND 2000),
  notice text NOT NULL CHECK(length(trim(notice)) BETWEEN 1 AND 2000), revision uuid NOT NULL DEFAULT gen_random_uuid(),
  published boolean NOT NULL, talent boolean NOT NULL, retention integer NOT NULL DEFAULT 365 CHECK(retention BETWEEN 30 AND 1095)
);
CREATE TABLE recruitment_private.openings (
  site_id uuid NOT NULL REFERENCES public.sites, id uuid DEFAULT gen_random_uuid(), PRIMARY KEY(site_id,id),
  slug text NOT NULL CHECK(slug ~ '^[a-z0-9][a-z0-9-]{1,62}$' AND slug NOT IN ('apply','talent','privacy')), UNIQUE(site_id,slug),
  title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 120), department text NOT NULL CHECK(length(trim(department)) BETWEEN 1 AND 120),
  branch uuid NOT NULL, FOREIGN KEY(site_id,branch) REFERENCES public.locations(site_id,id),
  location text NOT NULL CHECK(length(trim(location)) BETWEEN 1 AND 120),
  description text NOT NULL CHECK(length(trim(description)) BETWEEN 1 AND 4000),
  capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 500), revision uuid NOT NULL DEFAULT gen_random_uuid(),
  state text NOT NULL DEFAULT 'Draft' CHECK(state IN ('Draft','Open','Paused','Closed','Filled','Internal')),
  created timestamptz NOT NULL DEFAULT now()
);
-- A guest mailbox is unverified. Never merge two people on that basis.
CREATE TABLE recruitment_private.candidates (
  site_id uuid NOT NULL REFERENCES public.sites, id uuid DEFAULT gen_random_uuid(), PRIMARY KEY(site_id,id),
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
  email text NOT NULL CHECK(length(email)<=254 AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  consent boolean NOT NULL, created timestamptz NOT NULL DEFAULT now(), erased_at timestamptz
);
CREATE INDEX recruitment_contact_window ON recruitment_private.candidates(site_id,created);
CREATE TABLE recruitment_private.receipts (
  site_id uuid NOT NULL REFERENCES public.sites, request uuid NOT NULL, candidate uuid NOT NULL,
  PRIMARY KEY(site_id,request), FOREIGN KEY(site_id,candidate) REFERENCES recruitment_private.candidates,
  fingerprint bytea, withdrawal_hash bytea, created timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX recruitment_withdrawal ON recruitment_private.receipts(site_id,withdrawal_hash) WHERE withdrawal_hash IS NOT NULL;
CREATE INDEX recruitment_receipts_candidate ON recruitment_private.receipts(site_id,candidate);
CREATE TABLE recruitment_private.access (
  site_id uuid NOT NULL REFERENCES public.sites, member uuid NOT NULL REFERENCES public.site_members(id) ON DELETE CASCADE,
  actor uuid NOT NULL, role text NOT NULL CHECK(role IN ('recruiter','manager','interviewer','approver')),
  jobs uuid[] NOT NULL, until date NOT NULL, PRIMARY KEY(site_id,member)
);
CREATE TABLE recruitment_private.publications (
  site_id uuid NOT NULL, job uuid NOT NULL, revision uuid NOT NULL, PRIMARY KEY(site_id,job,revision),
  FOREIGN KEY(site_id,job) REFERENCES recruitment_private.openings, title text NOT NULL, location text NOT NULL, description text NOT NULL,
  created timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION recruitment_private.snapshot() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.state IN ('Open','Internal') THEN
    INSERT INTO recruitment_private.publications(site_id,job,revision,title,location,description)
      VALUES(NEW.site_id,NEW.id,NEW.revision,NEW.title,NEW.location,NEW.description);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION recruitment_private.snapshot() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER recruitment_snapshot AFTER INSERT OR UPDATE OF revision ON recruitment_private.openings
  FOR EACH ROW EXECUTE FUNCTION recruitment_private.snapshot();
CREATE TABLE recruitment_private.talent_pool (
  site_id uuid NOT NULL, id uuid DEFAULT gen_random_uuid(), PRIMARY KEY(site_id,id),
  candidate uuid NOT NULL, FOREIGN KEY(site_id,candidate) REFERENCES recruitment_private.candidates,
  request uuid NOT NULL, UNIQUE(site_id,request), resume text NOT NULL CHECK(length(resume) BETWEEN 1 AND 6000),
  portal uuid NOT NULL, notice text NOT NULL, created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE recruitment_private.applications (
  site_id uuid NOT NULL, id uuid DEFAULT gen_random_uuid(), PRIMARY KEY(site_id,id),
  candidate uuid NOT NULL, FOREIGN KEY(site_id,candidate) REFERENCES recruitment_private.candidates,
  job uuid NOT NULL, FOREIGN KEY(site_id,job) REFERENCES recruitment_private.openings,
  UNIQUE(site_id,candidate,job), request uuid NOT NULL, UNIQUE(site_id,request),
  resume text NOT NULL CHECK(length(resume) BETWEEN 1 AND 6000), publication uuid, portal uuid, notice text,
  stage text NOT NULL CHECK(stage IN ('Applied','Screening','Interview','Offer','Hired','Rejected','Withdrawn','Declined')),
  version integer NOT NULL DEFAULT 1, closed_reason text CHECK(length(trim(closed_reason)) BETWEEN 1 AND 300),
  created timestamptz NOT NULL DEFAULT now(), changed timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recruitment_queue ON recruitment_private.applications(site_id,created DESC,id);
CREATE INDEX recruitment_candidate_process ON recruitment_private.applications(site_id,candidate,created DESC);
CREATE INDEX recruitment_opening ON recruitment_private.applications(site_id,job,stage);
CREATE VIEW recruitment_private.inbox WITH (security_invoker=true) AS
  SELECT site_id,id,candidate,job,version,stage,created,resume,closed_reason FROM recruitment_private.applications
  UNION ALL SELECT site_id,id,candidate,NULL::uuid,1,'Talent',created,resume,NULL FROM recruitment_private.talent_pool;
CREATE TABLE recruitment_private.interviews (
  site_id uuid NOT NULL, application uuid NOT NULL, FOREIGN KEY(site_id,application) REFERENCES recruitment_private.applications,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), starts timestamptz NOT NULL, interviewer uuid NOT NULL,
  rating integer CHECK(rating BETWEEN 1 AND 5), evidence text CHECK(length(trim(evidence)) BETWEEN 1 AND 2000),
  ends timestamptz NOT NULL CHECK(ends>starts AND isfinite(ends)), cancelled boolean NOT NULL DEFAULT false
);
CREATE INDEX recruitment_calendar ON recruitment_private.interviews(interviewer,starts);
CREATE TABLE recruitment_private.offers (
  site_id uuid NOT NULL, application uuid NOT NULL, FOREIGN KEY(site_id,application) REFERENCES recruitment_private.applications,
  id uuid DEFAULT gen_random_uuid(), PRIMARY KEY(site_id,application,id),
  rate numeric(12,4) NOT NULL CHECK(rate>0 AND rate<=10000000), currency text NOT NULL CHECK(currency IN ('USD','EUR','MXN','CAD','AUD','GBP')),
  unit text NOT NULL CHECK(unit IN ('hourly','weekly','monthly')), starts date NOT NULL CHECK(isfinite(starts)),
  expires date NOT NULL CHECK(isfinite(expires)), state text NOT NULL CHECK(state IN ('Draft','Approved','Sent','Accepted','Declined','Withdrawn','Cancelled')),
  sent_at timestamptz, accepted_at timestamptz,
  created timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX recruitment_current_offer ON recruitment_private.offers(site_id,application) WHERE state IN ('Draft','Approved','Sent','Accepted');
CREATE TABLE recruitment_private.hires (
  site_id uuid NOT NULL, application uuid NOT NULL, PRIMARY KEY(site_id,application),
  offer uuid NOT NULL, FOREIGN KEY(site_id,application,offer) REFERENCES recruitment_private.offers,
  employee uuid NOT NULL, FOREIGN KEY(site_id,employee) REFERENCES public.attendance_employees(site_id,id),
  contract uuid UNIQUE REFERENCES attendance_private.pay_contracts(id), actor uuid NOT NULL, created timestamptz NOT NULL DEFAULT now(), request jsonb NOT NULL
);
CREATE TABLE recruitment_private.activity (
  site_id uuid NOT NULL REFERENCES public.sites, target uuid NOT NULL, actor uuid, event text NOT NULL,
  created timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX recruitment_audit ON recruitment_private.activity(site_id,target,created);
ALTER TABLE recruitment_private.portals ENABLE ROW LEVEL SECURITY;
ALTER TABLE recruitment_private.openings ENABLE ROW LEVEL SECURITY;
ALTER TABLE recruitment_private.candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE recruitment_private.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE recruitment_private.publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE recruitment_private.access ENABLE ROW LEVEL SECURITY;
ALTER TABLE recruitment_private.talent_pool ENABLE ROW LEVEL SECURITY;
ALTER TABLE recruitment_private.applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE recruitment_private.interviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE recruitment_private.offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE recruitment_private.hires ENABLE ROW LEVEL SECURITY;
ALTER TABLE recruitment_private.activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA recruitment_private FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.recruitment_public(p_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('slug',p.slug,'name',p.name,'about',p.about,'notice',p.notice,'revision',p.revision,'talent',p.talent,
    'jobs',coalesce((SELECT jsonb_agg(jsonb_build_object('slug',j.slug,'title',j.title,'description',j.description,
      'location',j.location,'revision',j.revision,'open',j.state='Open') ORDER BY j.created DESC,j.id)
      FROM recruitment_private.openings j JOIN public.locations l ON (l.site_id,l.id)=(j.site_id,j.branch)
      WHERE j.site_id=p.site_id AND l.is_active AND j.state IN ('Open','Paused')), '[]'))
  FROM recruitment_private.portals p JOIN public.sites s ON s.id=p.site_id
  WHERE p.slug=p_slug AND p.published AND s.archived_at IS NULL
$$;

CREATE FUNCTION public.recruitment_apply(p_slug text,p_job text,p_revision uuid,p_portal uuid,p_request uuid,
  p_name text,p_email text,p_resume text,p_consent boolean,p_ack boolean,p_code text DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='3s' AS $$
DECLARE p recruitment_private.portals; j uuid; c uuid; a uuid; mailbox text:=lower(trim(p_email));
  fingerprint bytea; prior bytea;
BEGIN
  IF p_ack IS NOT TRUE OR p_consent IS NULL OR p_request IS NULL OR p_name IS NULL OR p_resume IS NULL OR p_email IS NULL
    OR (p_code IS NOT NULL AND (NOT p_consent OR p_code !~ '^[a-f0-9]{64}$'))
    OR length(trim(p_name)) NOT BETWEEN 1 AND 120 OR length(trim(p_resume)) NOT BETWEEN 1 AND 6000 OR length(p_email)>254
    OR current_setting('transaction_isolation')<>'read committed' THEN RAISE invalid_parameter_value; END IF;
  -- Use the same site -> portal -> opening lock order as publication and hiring.
  PERFORM FROM public.sites s JOIN recruitment_private.portals pr ON s.id=pr.site_id
    WHERE pr.slug=p_slug AND s.archived_at IS NULL FOR SHARE OF s;
  IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
  SELECT * INTO p FROM recruitment_private.portals WHERE slug=p_slug FOR UPDATE;
  IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
  fingerprint:=sha256(convert_to(jsonb_build_array(p_job,p_revision,p_portal,trim(p_name),mailbox,trim(p_resume),p_consent,p_code)::text,'UTF8'));
  SELECT r.fingerprint INTO prior FROM recruitment_private.receipts r WHERE r.site_id=p.site_id AND r.request=p_request;
  IF FOUND THEN
    IF prior IS DISTINCT FROM fingerprint THEN RAISE invalid_parameter_value; END IF;
    RETURN true;
  END IF;
  IF NOT p.published OR p.revision IS DISTINCT FROM p_portal THEN RAISE invalid_parameter_value; END IF;
  IF p_job IS NULL THEN
    IF NOT p.talent OR NOT p_consent OR p_revision IS NOT NULL THEN RAISE invalid_parameter_value; END IF;
  ELSE
    SELECT o.id INTO j FROM recruitment_private.openings o JOIN public.locations l ON (l.site_id,l.id)=(o.site_id,o.branch)
      WHERE o.site_id=p.site_id AND o.slug=p_job AND o.state='Open' AND o.revision=p_revision AND l.is_active FOR SHARE OF o,l;
    IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
  END IF;
  IF (SELECT count(*) FROM recruitment_private.candidates WHERE site_id=p.site_id AND created>now()-interval '1 minute')>=60
    THEN RAISE invalid_parameter_value; END IF;
  INSERT INTO recruitment_private.candidates(site_id,name,email,consent) VALUES(p.site_id,trim(p_name),mailbox,p_consent) RETURNING id INTO c;
  INSERT INTO recruitment_private.receipts(site_id,request,candidate,fingerprint,withdrawal_hash)
    VALUES(p.site_id,p_request,c,fingerprint,sha256(convert_to(p_code,'UTF8')));
  IF j IS NULL THEN
    INSERT INTO recruitment_private.talent_pool(site_id,candidate,request,resume,portal,notice)
      VALUES(p.site_id,c,p_request,trim(p_resume),p.revision,p.notice) RETURNING id INTO a;
  ELSE
    INSERT INTO recruitment_private.applications(site_id,candidate,job,request,resume,publication,portal,notice,stage)
      VALUES(p.site_id,c,j,p_request,trim(p_resume),p_revision,p.revision,p.notice,'Applied') RETURNING id INTO a;
  END IF;
  INSERT INTO recruitment_private.activity(site_id,target,event) VALUES(p.site_id,a,CASE WHEN j IS NULL THEN 'Talent' ELSE 'Applied' END);
  RETURN true;
EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Submission unavailable' USING ERRCODE='22023';
END $$;
-- The receipt permits one operation only, even when the portal is unpublished.
CREATE FUNCTION public.recruitment_withdraw_contact(p_slug text,p_code text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='3s' AS $$
DECLARE s uuid; c uuid;
BEGIN
  IF p_code IS NULL OR p_code !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
  SELECT p.site_id,r.candidate INTO s,c FROM recruitment_private.portals p JOIN recruitment_private.receipts r ON r.site_id=p.site_id
    WHERE p.slug=p_slug AND r.withdrawal_hash=sha256(convert_to(p_code,'UTF8')) AND r.created>now()-interval '30 days';
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM FROM public.sites WHERE id=s FOR UPDATE;
  UPDATE recruitment_private.candidates SET consent=false WHERE site_id=s AND id=c AND consent AND erased_at IS NULL;
  IF FOUND THEN INSERT INTO recruitment_private.activity(site_id,target,event) VALUES(s,c,'Future contact withdrawn'); END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.recruitment_public(text),public.recruitment_apply(text,text,uuid,uuid,uuid,text,text,text,boolean,boolean,text),public.recruitment_withdraw_contact(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.recruitment_public(text),public.recruitment_apply(text,text,uuid,uuid,uuid,text,text,text,boolean,boolean,text),public.recruitment_withdraw_contact(text,text) TO anon,authenticated;
COMMIT;