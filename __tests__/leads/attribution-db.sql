-- Run with psql only in an empty disposable database. The real tracking RPC
-- is loaded from the sibling API checkout, not reimplemented in this fixture.
\set ON_ERROR_STOP on
CREATE ROLE authenticated;
CREATE ROLE anon;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.actor')::uuid $$;
CREATE FUNCTION public.user_can(uuid,text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.current_user_has_location_restrictions() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.site_member_has_access_seat(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE TABLE public.sites(id uuid PRIMARY KEY,user_id uuid,archived_at timestamptz);
CREATE TABLE public.site_members(id uuid,site_id uuid,user_id uuid,status text,role text,manually_disabled boolean,
  restrict_to_assigned_only boolean,blocked_screens text[]);
CREATE TABLE public.site_ownership(site_id uuid,user_id uuid);
CREATE TABLE public.leads(id uuid PRIMARY KEY,site_id uuid,user_id uuid,assignee_id uuid,status text,UNIQUE(site_id,id));
CREATE TABLE public.campaigns(id uuid PRIMARY KEY,site_id uuid);
CREATE TABLE public.segments(id uuid PRIMARY KEY,site_id uuid);
CREATE TABLE public.session_events(id uuid PRIMARY KEY,site_id text,event_type text,event_name text,url text,referrer text,
  visitor_id uuid,session_id uuid,segment_id uuid,"timestamp" bigint,properties jsonb,user_agent text,ip text,data jsonb,
  created_at timestamptz DEFAULT now());
CREATE TABLE public.visitor_sessions(id uuid PRIMARY KEY,visitor_id uuid,site_id uuid,landing_url text,current_url text,
  referrer text,started_at bigint,last_activity_at bigint,page_views integer,is_active boolean,lead_id uuid,
  device jsonb,browser jsonb,location jsonb,created_at timestamptz DEFAULT now());
CREATE TABLE public.tasks(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),site_id uuid,lead_id uuid,user_id uuid,assignee uuid,
  title text,description text,type text,status text,stage text,scheduled_date timestamptz,completed_date timestamptz,metadata jsonb);
\ir ../../../API/supabase/migrations/20260918233900_persist_tracking_event_batches.sql
\ir ../../supabase/migrations/20261228180000_lead_visit_attribution.sql

DO $$
DECLARE
  actor uuid := gen_random_uuid(); site uuid := gen_random_uuid(); recipient uuid := gen_random_uuid();
  other_lead uuid := gen_random_uuid(); campaign uuid := gen_random_uuid(); segment uuid := gen_random_uuid();
  session_key uuid := gen_random_uuid(); visitor uuid := gen_random_uuid(); ref uuid; page jsonb; output jsonb;
  colleague uuid := gen_random_uuid(); foreign_site uuid := gen_random_uuid();
BEGIN
  PERFORM set_config('test.actor',actor::text,true);
  INSERT INTO auth.users VALUES (actor);
  INSERT INTO auth.users VALUES (colleague);
  INSERT INTO public.sites VALUES (site,actor,NULL);
  INSERT INTO public.sites VALUES (foreign_site,colleague,NULL);
  INSERT INTO public.site_members VALUES (gen_random_uuid(),site,colleague,'active','collaborator',false,true,'{}');
  INSERT INTO public.leads VALUES (recipient,site,actor,NULL,'qualified'),(other_lead,site,actor,NULL,'new');
  INSERT INTO public.campaigns VALUES (campaign,site);
  INSERT INTO public.segments VALUES (segment,site);
  ASSERT NOT has_function_privilege('authenticated','public.persist_attributed_tracking_batch(jsonb)','EXECUTE');
  ASSERT NOT has_function_privilege('anon','public.issue_lead_attribution_link(uuid,uuid,uuid,uuid,uuid,text,jsonb)','EXECUTE');
  ASSERT has_function_privilege('authenticated','public.issue_lead_attribution_link(uuid,uuid,uuid,uuid,uuid,text,jsonb)','EXECUTE');
  ASSERT NOT has_schema_privilege('authenticated','lead_visit_private','USAGE');
  PERFORM set_config('test.actor',colleague::text,true);
  BEGIN
    PERFORM public.issue_lead_attribution_link(site,recipient,colleague,segment,campaign,'https://shop.test','{}');
    RAISE EXCEPTION 'Restricted member issued a link for an unassigned lead';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('test.actor',actor::text,true);
  BEGIN
    PERFORM public.issue_lead_attribution_link(site,recipient,actor,segment,gen_random_uuid(),'https://shop.test','{}');
    RAISE EXCEPTION 'Foreign campaign accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ref := public.issue_lead_attribution_link(site,recipient,actor,segment,campaign,'https://shop.test','{"utm_source":"email"}');
  ASSERT NOT EXISTS (SELECT FROM public.tasks);
  page := jsonb_build_object('site_id',site,'session_id',session_key,'visitor_id',visitor,'id',gen_random_uuid(),
    'timestamp',1000,'event_type','pageview','url','https://shop.test/start?utm_source=email','attribution_origin','https://shop.test',
    'attribution_hash',encode(sha256(convert_to(ref::text,'UTF8')),'hex'));
  PERFORM public.persist_attributed_tracking_batch(jsonb_build_array(page,
    page || jsonb_build_object('id',gen_random_uuid(),'event_type','click')));
  PERFORM public.persist_attributed_tracking_batch(jsonb_build_array(page));
  PERFORM public.persist_attributed_tracking_batch(jsonb_build_array(page || jsonb_build_object('id',gen_random_uuid())));
  ASSERT (SELECT count(*) FROM public.tasks)=1;
  ASSERT EXISTS (SELECT FROM public.tasks WHERE site_id=site AND lead_id=recipient AND user_id=actor AND assignee=actor
    AND status='completed' AND type='website_visit' AND completed_date IS NOT NULL AND stage='decision'
    AND metadata->>'campaign_id'=campaign::text AND metadata->>'segment_id'=segment::text AND metadata->>'event_id'=page->>'id');
  ASSERT (SELECT count(*) FROM public.session_events)=3;
  ASSERT NOT EXISTS (SELECT FROM public.visitor_sessions WHERE lead_id IS NOT NULL);
  output := public.lead_digital_behavior(site,recipient,1,20);
  ASSERT output#>>'{summary,pageview}'='1' AND output->>'totalSessions'='1' AND output#>>'{data,0,id}'=page->>'id';
  ASSERT output#>>'{data,0,url}'='https://shop.test/start';
  ASSERT public.lead_digital_behavior(site,other_lead,1,20)#>>'{pagination,total}'='0';
  ASSERT public.lead_digital_behavior(site,recipient,1,20,'click')#>>'{pagination,total}'='0';
  PERFORM public.persist_attributed_tracking_batch(jsonb_build_array(page || jsonb_build_object(
    'site_id',foreign_site,'session_id',gen_random_uuid(),'id',gen_random_uuid())));
  ASSERT (SELECT count(*) FROM public.tasks)=1;
  UPDATE public.visitor_sessions SET lead_id=other_lead;
  PERFORM public.persist_attributed_tracking_batch(jsonb_build_array(page || jsonb_build_object('id',gen_random_uuid())));
  INSERT INTO public.visitor_sessions(id,site_id,visitor_id,lead_id) VALUES (gen_random_uuid(),site,visitor,other_lead);
  PERFORM public.persist_attributed_tracking_batch(jsonb_build_array(page || jsonb_build_object(
    'id',gen_random_uuid(),'session_id',(SELECT id FROM public.visitor_sessions WHERE site_id=site AND id<>session_key))));
  ASSERT (SELECT count(*) FROM public.tasks)=1;
  ASSERT public.lead_digital_behavior(site,other_lead,1,20)#>>'{pagination,total}'='4';
  page := page || jsonb_build_object('id',gen_random_uuid(),'session_id',gen_random_uuid());
  PERFORM public.persist_attributed_tracking_batch(jsonb_build_array(page || '{"attribution_origin":"https://other.test"}'));
  PERFORM public.persist_attributed_tracking_batch(jsonb_build_array(page || jsonb_build_object('id',gen_random_uuid(),'attribution_hash','bogus')));
  ASSERT (SELECT count(*) FROM public.tasks)=1;
  PERFORM public.persist_attributed_tracking_batch(jsonb_build_array(page || jsonb_build_object('id',gen_random_uuid())));
  ASSERT (SELECT count(*) FROM public.tasks)=2;
  UPDATE lead_visit_private.links SET expires_at=now()-interval '1 second';
  PERFORM public.persist_attributed_tracking_batch(jsonb_build_array(page || jsonb_build_object('id',gen_random_uuid(),'session_id',gen_random_uuid())));
  ASSERT (SELECT count(*) FROM public.tasks)=2;
  UPDATE lead_visit_private.links SET expires_at=now()+interval '1 day';
  UPDATE lead_visit_private.links SET revoked_at=now();
  PERFORM public.persist_attributed_tracking_batch(jsonb_build_array(page || jsonb_build_object('id',gen_random_uuid(),'session_id',gen_random_uuid())));
  ASSERT (SELECT count(*) FROM public.tasks)=2;
  PERFORM set_config('test.actor',gen_random_uuid()::text,true);
  BEGIN
    PERFORM public.lead_digital_behavior(site,recipient,1,20);
    RAISE EXCEPTION 'Another site member read the lead';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;