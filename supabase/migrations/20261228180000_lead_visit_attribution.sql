BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE SCHEMA lead_visit_private;
REVOKE ALL ON SCHEMA lead_visit_private FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE lead_visit_private.links (
  digest text PRIMARY KEY,
  site_id uuid NOT NULL,
  lead_id uuid NOT NULL,
  issuer uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  member_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  segment_id uuid REFERENCES public.segments(id) ON DELETE SET NULL,
  campaign_id uuid REFERENCES public.campaigns(id) ON DELETE SET NULL,
  origin text NOT NULL,
  tags jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '90 days',
  revoked_at timestamptz,
  FOREIGN KEY (site_id, lead_id) REFERENCES public.leads(site_id,id) ON DELETE CASCADE
);
CREATE INDEX links_recipient ON lead_visit_private.links(site_id,lead_id);
CREATE INDEX links_issuer ON lead_visit_private.links(issuer,created_at);
CREATE INDEX links_member ON lead_visit_private.links(member_id);
CREATE INDEX links_campaign ON lead_visit_private.links(campaign_id);
CREATE INDEX links_segment ON lead_visit_private.links(segment_id);

-- A receipt survives raw analytics retention. It grants no visitor or chat identity.
CREATE TABLE lead_visit_private.visits (
  link_digest text NOT NULL REFERENCES lead_visit_private.links(digest) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  event_id uuid UNIQUE NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(link_digest,session_id)
);
ALTER TABLE lead_visit_private.links ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_visit_private.visits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA lead_visit_private FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION lead_visit_private.allowed(p_site uuid,p_lead uuid,p_actor uuid,p_write boolean)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT FROM public.leads l JOIN public.sites s ON s.id=l.site_id AND s.archived_at IS NULL
    WHERE l.site_id=p_site AND l.id=p_lead AND (
      s.user_id=p_actor OR EXISTS (
        SELECT FROM public.site_members m WHERE m.site_id=p_site AND m.user_id=p_actor
          AND m.status='active' AND NOT m.manually_disabled AND public.site_member_has_access_seat(m.id)
          AND (NOT p_write OR m.role IN ('owner','admin','collaborator'))
          AND (m.role IN ('owner','admin') OR (NOT ('leads'=ANY(m.blocked_screens))
            AND (NOT p_write OR NOT ('tasks'=ANY(m.blocked_screens)))))
          AND (NOT m.restrict_to_assigned_only OR l.user_id=p_actor OR l.assignee_id=p_actor
            OR EXISTS (SELECT FROM public.site_ownership o WHERE o.site_id=p_site AND o.user_id=p_actor))
      )
    )
  )
$$;
REVOKE ALL ON FUNCTION lead_visit_private.allowed(uuid,uuid,uuid,boolean) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.issue_lead_attribution_link(p_site uuid,p_lead uuid,p_member uuid,p_segment uuid,
  p_campaign uuid,p_origin text,p_tags jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid(); ref uuid := gen_random_uuid();
BEGIN
  IF actor IS NULL OR public.current_user_has_location_restrictions() IS NOT FALSE
    OR public.user_can(p_site,'insert') IS NOT TRUE
    OR NOT lead_visit_private.allowed(p_site,p_lead,actor,true)
    OR (p_member IS NOT NULL AND NOT lead_visit_private.allowed(p_site,p_lead,p_member,false))
    OR (p_segment IS NOT NULL AND NOT EXISTS (SELECT FROM public.segments WHERE site_id=p_site AND id=p_segment))
    OR (p_campaign IS NOT NULL AND NOT EXISTS (SELECT FROM public.campaigns WHERE site_id=p_site AND id=p_campaign))
  THEN RAISE EXCEPTION 'Attribution unavailable' USING ERRCODE='42501'; END IF;
  IF p_origin IS NULL OR length(p_origin)>512 OR p_origin !~ '^https?://[a-z0-9.-]+(:[0-9]{1,5})?$'
    OR jsonb_typeof(p_tags) IS DISTINCT FROM 'object' OR octet_length(p_tags::text)>4096
    OR p_tags - ARRAY['utm_source','utm_medium','utm_content','utm_term'] <> '{}'::jsonb
    OR EXISTS (SELECT FROM jsonb_each(p_tags) t WHERE jsonb_typeof(t.value)<>'string' OR length(t.value #>> '{}')>512)
  THEN RAISE EXCEPTION 'Invalid link parameters' USING ERRCODE='22023'; END IF;
  IF (SELECT count(*) FROM lead_visit_private.links WHERE issuer=actor AND created_at>now()-interval '1 minute') >= 60
  THEN RAISE EXCEPTION 'Link creation limit reached' USING ERRCODE='P0001'; END IF;
  INSERT INTO lead_visit_private.links(digest,site_id,lead_id,issuer,member_id,segment_id,campaign_id,origin,tags)
    VALUES (encode(sha256(convert_to(ref::text,'UTF8')),'hex'),p_site,p_lead,actor,p_member,p_segment,p_campaign,p_origin,p_tags);
  RETURN ref;
END;
$$;
REVOKE ALL ON FUNCTION public.issue_lead_attribution_link(uuid,uuid,uuid,uuid,uuid,text,jsonb) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.issue_lead_attribution_link(uuid,uuid,uuid,uuid,uuid,text,jsonb) TO authenticated;

-- The existing queue worker calls this only for batches containing an admitted pageview.
-- Keep the original batch ownership checks, event deduplication and acknowledgement contract.
CREATE FUNCTION public.persist_attributed_tracking_batch(p_events jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb; candidate record; saved uuid; existing uuid[];
BEGIN
  IF jsonb_typeof(p_events) IS DISTINCT FROM 'array' OR jsonb_array_length(p_events) NOT BETWEEN 1 AND 100
  THEN RAISE EXCEPTION 'Invalid tracking batch'; END IF;
  SELECT ARRAY(SELECT e.id FROM jsonb_array_elements(p_events) x JOIN public.session_events e ON e.id=(x->>'id')::uuid)
    INTO existing;
  result := public.persist_tracking_event_batch(p_events);
  FOR candidate IN
    SELECT l.*, e.id AS event_id, e.session_id, e.created_at AS visited_at, lead.status
    FROM jsonb_array_elements(p_events) WITH ORDINALITY AS x(item,seq)
    JOIN lead_visit_private.links l ON l.digest=x.item->>'attribution_hash'
      AND l.site_id=(x.item->>'site_id')::uuid AND l.origin=x.item->>'attribution_origin'
    JOIN public.leads lead ON lead.site_id=l.site_id AND lead.id=l.lead_id
    JOIN public.session_events e ON e.id=(x.item->>'id')::uuid AND e.site_id=l.site_id::text
      AND e.event_type='pageview' AND e.session_id=(x.item->>'session_id')::uuid
      AND e.visitor_id=(x.item->>'visitor_id')::uuid AND e.url=x.item->>'url'
    JOIN public.visitor_sessions vs ON vs.id=e.session_id AND vs.visitor_id=e.visitor_id AND vs.site_id=l.site_id
    WHERE x.item->>'event_type'='pageview' AND NOT (e.id=ANY(existing))
      AND (vs.lead_id IS NULL OR vs.lead_id=l.lead_id)
      AND l.revoked_at IS NULL AND l.expires_at>now() AND lead_visit_private.allowed(l.site_id,l.lead_id,l.issuer,true)
      AND (l.member_id IS NULL OR lead_visit_private.allowed(l.site_id,l.lead_id,l.member_id,false))
    ORDER BY x.seq
  LOOP
    INSERT INTO lead_visit_private.visits(link_digest,session_id,event_id)
      VALUES (candidate.digest,candidate.session_id,candidate.event_id) ON CONFLICT DO NOTHING RETURNING event_id INTO saved;
    IF saved IS NULL THEN CONTINUE; END IF;
    INSERT INTO public.tasks(site_id,lead_id,user_id,assignee,title,description,type,status,stage,scheduled_date,completed_date,metadata)
    VALUES (candidate.site_id,candidate.lead_id,candidate.issuer,candidate.member_id,'Website Visit',
      'Visit via an attribution link to ' || candidate.origin || '. Visitor identity not verified by this link.',
      'website_visit','completed',CASE WHEN candidate.status IN ('qualified','lost') THEN 'decision'
        WHEN candidate.status IN ('contacted','cold') THEN 'consideration' WHEN candidate.status='converted' THEN 'purchase'
        ELSE 'awareness' END,candidate.visited_at,candidate.visited_at,
      candidate.tags || jsonb_build_object('source','attribution_link','event_id',saved,'session_id',candidate.session_id,
        'campaign_id',candidate.campaign_id,'segment_id',candidate.segment_id,'attributed_user_id',candidate.member_id));
  END LOOP;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.persist_attributed_tracking_batch(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.persist_attributed_tracking_batch(jsonb) TO service_role;

-- Scope normal activity to linked sessions, not every session on the same browser.
-- Only the receipted pageview is visible for an otherwise anonymous session.
CREATE FUNCTION public.lead_digital_behavior(p_site uuid,p_lead uuid,p_page integer,p_size integer,
  p_event text DEFAULT NULL,p_start timestamptz DEFAULT NULL,p_end timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR public.user_can(p_site,'select') IS NOT TRUE
    OR public.current_user_has_location_restrictions() IS NOT FALSE
    OR NOT lead_visit_private.allowed(p_site,p_lead,auth.uid(),false)
  THEN RAISE EXCEPTION 'Lead unavailable' USING ERRCODE='42501'; END IF;
  IF p_page IS NULL OR p_page NOT BETWEEN 1 AND 100000 OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 100
    OR length(p_event)>100 OR p_start>p_end THEN RAISE EXCEPTION 'Invalid filters' USING ERRCODE='22023'; END IF;
  RETURN (
    WITH identified AS MATERIALIZED (
      SELECT id,visitor_id FROM public.visitor_sessions WHERE site_id=p_site AND lead_id=p_lead
    ), attributed AS MATERIALIZED (
      SELECT v.event_id,v.session_id FROM lead_visit_private.visits v
      JOIN lead_visit_private.links l ON l.digest=v.link_digest WHERE l.site_id=p_site AND l.lead_id=p_lead
    ), matches AS MATERIALIZED (
      SELECT e.id,e.created_at,e.event_type,e.session_id,false AS attributed FROM identified i
      JOIN public.session_events e ON e.session_id=i.id AND e.site_id=p_site::text AND e.visitor_id=i.visitor_id
      WHERE NOT EXISTS (SELECT FROM lead_visit_private.visits v WHERE v.event_id=e.id)
        AND (p_start IS NULL OR e.created_at>=p_start) AND (p_end IS NULL OR e.created_at<=p_end)
      UNION ALL
      SELECT e.id,e.created_at,e.event_type,e.session_id,true FROM attributed a
      JOIN public.session_events e ON e.id=a.event_id AND e.site_id=p_site::text AND e.session_id=a.session_id
      WHERE (p_start IS NULL OR e.created_at>=p_start) AND (p_end IS NULL OR e.created_at<=p_end)
    ), filtered AS (
      SELECT * FROM matches WHERE p_event IS NULL OR event_type=p_event
    ), page AS (
      SELECT * FROM filtered ORDER BY created_at DESC,id DESC LIMIT p_size OFFSET (p_page-1)*p_size
    ), profiles AS (
      SELECT CASE WHEN vs.lead_id=p_lead THEN vs.device->>'type' END AS device,
        CASE WHEN vs.lead_id=p_lead THEN split_part(vs.browser->>'language','-',1) END AS language,
        CASE WHEN vs.lead_id=p_lead THEN vs.location->>'country' END AS region
      FROM public.visitor_sessions vs WHERE vs.site_id=p_site AND vs.id IN (
        SELECT id FROM identified UNION SELECT session_id FROM matches WHERE attributed)
        AND ((p_start IS NULL OR vs.created_at>=p_start) AND (p_end IS NULL OR vs.created_at<=p_end)
          OR vs.id IN (SELECT session_id FROM matches WHERE attributed))
    )
    SELECT jsonb_build_object(
      'data',coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'event_type',e.event_type,
          'event_name',CASE WHEN p.attributed THEN 'Website Visit (attribution link)' ELSE e.event_name END,
          'url',CASE WHEN p.attributed THEN split_part(split_part(e.url,'?',1),'#',1) ELSE e.url END,
          'timestamp',e.timestamp,'created_at',e.created_at,'data',CASE WHEN NOT p.attributed THEN jsonb_build_object(
            'page_title',e.data->>'page_title','element_text',e.data->>'element_text','scroll_depth',e.data->>'scroll_depth') END
        ) ORDER BY p.created_at DESC,p.id DESC) FROM page p JOIN public.session_events e ON e.id=p.id),'[]'::jsonb),
      'pagination',jsonb_build_object('page',p_page,'pageSize',p_size,'total',(SELECT count(*) FROM filtered),
        'totalPages',(SELECT (count(*)+p_size-1)/p_size FROM filtered)),
      'summary',coalesce((SELECT jsonb_object_agg(event_type,n) FROM (SELECT event_type,count(*) n FROM matches GROUP BY event_type) s),'{}'::jsonb),
      'totalSessions',count(*),'topDevice',coalesce(mode() WITHIN GROUP (ORDER BY device),'Unknown'),
      'topLanguage',coalesce(mode() WITHIN GROUP (ORDER BY language),'Unknown'),
      'topRegion',coalesce(mode() WITHIN GROUP (ORDER BY region),'Unknown')) FROM profiles
  );
END;
$$;
REVOKE ALL ON FUNCTION public.lead_digital_behavior(uuid,uuid,integer,integer,text,timestamptz,timestamptz) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.lead_digital_behavior(uuid,uuid,integer,integer,text,timestamptz,timestamptz) TO authenticated;

COMMIT;