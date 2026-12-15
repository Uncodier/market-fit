BEGIN;
SET LOCAL lock_timeout='5s';

-- A stored job actor is provenance, not a credential. A worker-only request
-- cannot evaluate arbitrary user RLS. Deny before looking up bytes, granting
-- a lease or admitting a charge. Keep all worker RPCs off the user role.
CREATE FUNCTION canvas_private.job_allowed(j canvas_private.media_jobs) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path='' AS $$
BEGIN
  IF NOT canvas_private.is_request_actor(j.actor) THEN RETURN false; END IF;
  RETURN EXISTS(SELECT FROM canvas_private.media_layers l JOIN canvas_private.read_layer(j.site_id,j.canvas_id,j.version,l.layer_id) v ON (v.asset_id,v.job_id)=(j.asset_id,j.id)
    WHERE (l.canvas_id,l.version,l.job_id)=(j.canvas_id,j.version,j.id)) AND EXISTS(SELECT FROM public.canvases WHERE id=j.canvas_id AND archived_at IS NULL);
END; $$;
CREATE FUNCTION canvas_private.stop_job(p_id uuid,p_status text,p_reason text) RETURNS void LANGUAGE sql SET search_path='' AS $$
  UPDATE canvas_private.media_jobs SET status=CASE WHEN p_status<>'ready' AND EXISTS(SELECT FROM canvas_private.media_refs WHERE job_id=p_id) THEN 'partial' ELSE p_status END,
    reason=p_reason,lease=NULL,expires=NULL WHERE id=p_id;
$$;
CREATE FUNCTION public.canvas_media_claim() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j canvas_private.media_jobs;s canvas_private.verified_sources;pos int;
BEGIN
  SELECT q.* INTO j FROM canvas_private.media_jobs q JOIN public.canvas_site_features f ON f.site_id=q.site_id
    WHERE f.editor_enabled AND f.media_enabled AND ((q.status='processing' AND q.expires<clock_timestamp()) OR (q.status='queued'
      AND NOT EXISTS(SELECT FROM canvas_private.media_jobs live WHERE live.site_id=q.site_id AND live.status='processing')))
    ORDER BY q.created_at,q.id LIMIT 1 FOR UPDATE OF f,q SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF EXISTS(SELECT FROM canvas_private.media_windows WHERE job_id=j.id AND status IN ('unknown','dispatching')) THEN
    UPDATE canvas_private.media_windows SET status='unknown' WHERE job_id=j.id AND status='dispatching';
    PERFORM canvas_private.stop_job(j.id,'blocked','unknown_outcome'); RETURN NULL;
  END IF;
  IF NOT canvas_private.job_allowed(j) OR j.attempts>=3 THEN PERFORM canvas_private.stop_job(j.id,'blocked','admission_unavailable'); RETURN NULL; END IF;
  SELECT * INTO STRICT s FROM canvas_private.verified_sources WHERE (site_id,asset_id,digest)=(j.site_id,j.asset_id,j.digest);
  UPDATE canvas_private.media_jobs SET status='processing',attempts=attempts+1,lease=gen_random_uuid(),expires=clock_timestamp()+interval '8 minutes'
    WHERE id=j.id RETURNING * INTO j;
  SELECT coalesce(max(to_ms),0) INTO pos FROM canvas_private.media_windows WHERE job_id=j.id AND status IN ('complete','silent');
  RETURN jsonb_build_object('id',j.id,'lease',j.lease,'site_id',j.site_id,'asset_id',j.asset_id,'key',s.object_key,'mime',s.mime,'digest',s.digest,'bytes',s.bytes,
    'profile',j.profile,'next_ms',pos,'probed',j.duration IS NOT NULL);
END; $$;
CREATE FUNCTION canvas_private.live_job(p_id uuid,p_lease uuid) RETURNS canvas_private.media_jobs LANGUAGE plpgsql SET search_path='' AS $$
DECLARE j canvas_private.media_jobs;
BEGIN
  SELECT * INTO j FROM canvas_private.media_jobs WHERE (id,lease,status)=(p_id,p_lease,'processing') AND expires>clock_timestamp() FOR UPDATE;
  IF FOUND AND canvas_private.job_allowed(j) THEN RETURN j; END IF;
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Lease or source unavailable';
END; $$;
CREATE FUNCTION public.canvas_media_probe(p_id uuid,p_lease uuid,p_duration int,p_audio boolean,p_video boolean,p_frames jsonb,p_frames_ok boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j canvas_private.media_jobs;f jsonb;pic bytea;total int:=0;
BEGIN
  j:=canvas_private.live_job(p_id,p_lease);
  IF j.duration IS NOT NULL OR p_duration NOT BETWEEN 1 AND 7200000 OR p_duration IS NULL OR p_audio IS NULL OR p_video IS NULL OR NOT(p_audio OR p_video)
    OR p_frames_ok IS NULL OR jsonb_typeof(p_frames) IS DISTINCT FROM 'array' OR jsonb_array_length(p_frames)>8 OR octet_length(p_frames::text)>8500000
    OR (NOT p_video AND jsonb_array_length(p_frames)<>0) OR (p_video AND p_frames_ok AND jsonb_array_length(p_frames)=0) THEN RAISE data_exception; END IF;
  FOR f IN SELECT * FROM jsonb_array_elements(p_frames) LOOP
    pic:=decode(f->>'jpeg','base64');total:=total+octet_length(pic);
    IF total>6291456 OR (f->>'at_ms')::int NOT BETWEEN 0 AND p_duration-1 OR substring(pic FROM 1 FOR 2)<>decode('ffd8','hex') OR substring(pic FROM length(pic)-1)<>decode('ffd9','hex') THEN RAISE data_exception; END IF;
    INSERT INTO canvas_private.media_refs(job_id,kind,from_ms,to_ms,width,height,jpeg) VALUES(j.id,'frame',(f->>'at_ms')::int,(f->>'at_ms')::int,(f->>'width')::int,(f->>'height')::int,pic);
  END LOOP;
  UPDATE canvas_private.media_jobs SET duration=p_duration,has_audio=p_audio,has_video=p_video,frames_ok=p_frames_ok WHERE id=j.id;
  IF NOT p_audio THEN PERFORM canvas_private.stop_job(j.id,CASE WHEN p_frames_ok THEN 'ready' ELSE 'failed' END,CASE WHEN p_frames_ok THEN 'no_audio' ELSE 'frames_failed' END); END IF;
  RETURN true;
END; $$;
CREATE FUNCTION public.canvas_media_begin_window(p_id uuid,p_lease uuid,p_from int,p_to int,p_silent boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j canvas_private.media_jobs;pol canvas_private.media_policies;conn record;op uuid;bill jsonb;day_utc date:=(now() AT TIME ZONE 'UTC')::date;
BEGIN
  j:=canvas_private.live_job(p_id,p_lease);
  IF j.duration IS NULL OR j.has_audio IS NOT TRUE OR p_silent IS NULL OR p_from IS NULL OR p_to IS NULL OR p_from%30000<>0 OR p_from<0 OR p_from>=j.duration
    OR p_to<>least(j.duration,p_from+30000) OR (p_from<>0 AND NOT EXISTS(SELECT FROM canvas_private.media_windows WHERE job_id=j.id AND to_ms=p_from AND status IN ('complete','silent')))
    THEN RAISE data_exception; END IF;
  IF EXISTS(SELECT FROM canvas_private.media_windows WHERE job_id=j.id AND from_ms=p_from) THEN RETURN '{"dispatch":false}'; END IF;
  IF p_silent THEN
    INSERT INTO canvas_private.media_windows(job_id,from_ms,to_ms,status) VALUES(j.id,p_from,p_to,'silent');
  ELSE
    SELECT * INTO pol FROM canvas_private.media_policies WHERE site_id=j.site_id AND expires_at>now() FOR SHARE;
    IF NOT FOUND OR canvas_private.processing_profile(j.site_id)<>j.profile THEN PERFORM canvas_private.stop_job(j.id,'blocked','policy_disabled'); RETURN '{"dispatch":false}'; END IF;
    SELECT id,status,policy_version,credential_version INTO conn FROM public.openrouter_customer_connections WHERE site_id=j.site_id AND selected FOR SHARE;
    IF (pol.payer='platform' AND FOUND) OR (pol.payer='customer' AND (NOT FOUND OR (conn.id,conn.status,conn.policy_version,conn.credential_version)
      IS DISTINCT FROM (pol.connection_id,'connected'::text,pol.policy_version,pol.credential_version))) THEN
      PERFORM canvas_private.stop_job(j.id,'blocked','route_changed'); RETURN '{"dispatch":false}'; END IF;
    INSERT INTO canvas_private.media_spend VALUES(j.site_id,day_utc,0) ON CONFLICT DO NOTHING;
    PERFORM 1 FROM canvas_private.media_spend WHERE site_id=j.site_id AND day=day_utc AND windows<pol.daily_windows FOR UPDATE;
    IF NOT FOUND THEN PERFORM canvas_private.stop_job(j.id,'blocked','daily_limit'); RETURN '{"dispatch":false}'; END IF;
    op:=gen_random_uuid();
    IF pol.payer='platform' THEN
      bill:=public.deduct_credits(j.site_id,0.1::numeric,'audio_transcription','Canvas audio transcription',jsonb_build_object('operation_id',op,'canvas_media_job',j.id));
      IF bill->'success' IS DISTINCT FROM 'true'::jsonb THEN PERFORM canvas_private.stop_job(j.id,'blocked','billing_unavailable'); RETURN '{"dispatch":false}'; END IF;
    END IF;
    INSERT INTO canvas_private.media_windows(job_id,from_ms,to_ms,status,operation_id) VALUES(j.id,p_from,p_to,'dispatching',op);
    UPDATE canvas_private.media_spend SET windows=windows+1 WHERE site_id=j.site_id AND day=day_utc;
    RETURN jsonb_build_object('dispatch',true,'operation_id',op);
  END IF;
  PERFORM canvas_private.advance_media(j,p_to); RETURN '{"dispatch":false}';
END; $$;
CREATE FUNCTION canvas_private.advance_media(j canvas_private.media_jobs,p_to int) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF p_to=j.duration THEN PERFORM canvas_private.stop_job(j.id,CASE WHEN j.frames_ok THEN 'ready' ELSE 'partial' END,
    CASE WHEN NOT j.frames_ok THEN 'frames_failed' WHEN NOT EXISTS(SELECT FROM canvas_private.media_windows WHERE job_id=j.id AND status='complete') THEN 'no_speech' END);
  ELSE UPDATE canvas_private.media_jobs SET status='queued',attempts=0,lease=NULL,expires=NULL WHERE id=j.id; END IF;
END; $$;
CREATE FUNCTION public.canvas_media_complete(p_id uuid,p_lease uuid,p_operation uuid,p_text text,p_topic text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j canvas_private.media_jobs;w canvas_private.media_windows;
BEGIN
  j:=canvas_private.live_job(p_id,p_lease);
  IF p_text IS NULL OR length(btrim(p_text)) NOT BETWEEN 1 AND 12000 OR length(p_topic)>400 THEN RAISE data_exception; END IF;
  UPDATE canvas_private.media_windows SET status='complete' WHERE job_id=j.id AND operation_id=p_operation AND status='dispatching' RETURNING * INTO STRICT w;
  INSERT INTO canvas_private.media_refs(job_id,kind,from_ms,to_ms,excerpt) VALUES(j.id,'transcript',w.from_ms,w.to_ms,p_text);
  IF length(btrim(p_topic))>0 THEN INSERT INTO canvas_private.media_refs(job_id,kind,from_ms,to_ms,excerpt) VALUES(j.id,'topic',w.from_ms,w.to_ms,p_topic); END IF;
  PERFORM canvas_private.advance_media(j,w.to_ms); RETURN true;
END; $$;
CREATE FUNCTION public.canvas_media_halt(p_id uuid,p_lease uuid,p_reason text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM 1 FROM canvas_private.media_jobs WHERE (id,lease,status)=(p_id,p_lease,'processing') FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE canvas_private.media_windows SET status='unknown' WHERE job_id=p_id AND status='dispatching';
  IF FOUND THEN PERFORM canvas_private.stop_job(p_id,'blocked','unknown_outcome');
  ELSIF p_reason IN ('policy_disabled','route_changed','provider_unavailable') THEN PERFORM canvas_private.stop_job(p_id,'blocked',p_reason);
  ELSE PERFORM canvas_private.stop_job(p_id,'failed','source_unavailable'); END IF;
  RETURN true;
END; $$;
REVOKE ALL ON FUNCTION canvas_private.job_allowed(canvas_private.media_jobs),canvas_private.stop_job(uuid,text,text),canvas_private.live_job(uuid,uuid),
  canvas_private.advance_media(canvas_private.media_jobs,int) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.canvas_media_claim(),public.canvas_media_probe(uuid,uuid,int,boolean,boolean,jsonb,boolean),public.canvas_media_begin_window(uuid,uuid,int,int,boolean),
  public.canvas_media_complete(uuid,uuid,uuid,text,text),public.canvas_media_halt(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
-- 14600 grants the worker role only. No intermediate service-role access.
NOTIFY pgrst,'reload schema';
COMMIT;