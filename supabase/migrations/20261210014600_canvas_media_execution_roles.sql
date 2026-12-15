BEGIN;
SET LOCAL lock_timeout='5s';

-- These are purpose-specific JWT roles, not service_role, authenticated, or
-- login accounts. Only a trusted operator can provision their signed tokens.
CREATE ROLE canvas_source_attester NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE ROLE canvas_media_worker NOLOGIN NOINHERIT NOBYPASSRLS;
GRANT canvas_source_attester,canvas_media_worker TO authenticator;
GRANT USAGE ON SCHEMA public TO canvas_source_attester,canvas_media_worker;
GRANT USAGE ON SCHEMA storage,canvas_private TO canvas_media_worker;

REVOKE EXECUTE ON FUNCTION public.canvas_attest_source(uuid,uuid,uuid,text,text,int,uuid,text) FROM service_role;
GRANT EXECUTE ON FUNCTION public.canvas_attest_source(uuid,uuid,uuid,text,text,int,uuid,text) TO canvas_source_attester;
REVOKE EXECUTE ON FUNCTION public.canvas_media_claim(),public.canvas_media_probe(uuid,uuid,int,boolean,boolean,jsonb,boolean),
  public.canvas_media_begin_window(uuid,uuid,int,int,boolean),public.canvas_media_complete(uuid,uuid,uuid,text,text),public.canvas_media_halt(uuid,uuid,text) FROM service_role;
GRANT EXECUTE ON FUNCTION public.canvas_media_claim(),public.canvas_media_probe(uuid,uuid,int,boolean,boolean,jsonb,boolean),
  public.canvas_media_begin_window(uuid,uuid,int,int,boolean),public.canvas_media_complete(uuid,uuid,uuid,text,text),public.canvas_media_halt(uuid,uuid,text) TO canvas_media_worker;

CREATE FUNCTION canvas_private.worker_can_read(bucket text,object_name text,object_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT bucket='canvas-sources' AND EXISTS (
    SELECT FROM canvas_private.verified_sources s JOIN canvas_private.media_jobs j USING(site_id,asset_id,digest)
    WHERE s.object_key=object_name AND s.object_id=worker_can_read.object_id AND j.status='processing' AND j.expires>statement_timestamp()
      AND canvas_private.job_allowed(j));
$$;
CREATE INDEX canvas_verified_object ON canvas_private.verified_sources(object_id,object_key);
CREATE INDEX canvas_prepared_object ON canvas_private.source_prepares(object_id,object_key);
REVOKE ALL ON FUNCTION canvas_private.worker_can_read(text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION canvas_private.worker_can_read(text,text,uuid) TO canvas_media_worker;
GRANT SELECT ON storage.objects TO canvas_media_worker;
-- A permissive policy elsewhere, even one targeting PUBLIC, may not widen this.
CREATE POLICY canvas_worker_guard ON storage.objects AS RESTRICTIVE FOR SELECT TO canvas_media_worker
  USING (archived_at IS NULL AND is_delete_marker IS FALSE AND canvas_private.worker_can_read(bucket_id,name,id));
CREATE POLICY canvas_worker_source_only ON storage.objects FOR SELECT TO canvas_media_worker USING(bucket_id='canvas-sources');

-- A catalog delete followed by reusing the same asset UUID must not transfer
-- another person's leftover private object. New Storage writes record the
-- verified uploader sub in owner_id. Missing/legacy ownership is not guessed.
CREATE FUNCTION canvas_private.source_owner_matches(object_name text,source_owner text) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT EXISTS(SELECT FROM public.assets a WHERE a.file_path='canvas-sources/'||object_name
    AND a.id::text=split_part(object_name,'/',2) AND a.site_id::text=split_part(object_name,'/',1)
    AND a.user_id::text=source_owner AND a.is_public IS FALSE);
$$;
REVOKE ALL ON FUNCTION canvas_private.source_owner_matches(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION canvas_private.source_owner_matches(text,text) TO authenticated;
CREATE POLICY canvas_source_creator_guard ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
  USING(bucket_id<>'canvas-sources' OR (archived_at IS NULL AND is_delete_marker IS FALSE AND canvas_private.source_owner_matches(name,owner_id)));
CREATE POLICY canvas_source_creator_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK(bucket_id<>'canvas-sources' OR owner_id=auth.uid()::text);

-- Retire both the attestation and derivatives on actual Storage erasure or a
-- replaced generation. Catalog deletion is handled by the verified_sources
-- FK. Historical revision pins retain identity only, never a grant to bytes.
CREATE FUNCTION canvas_private.retire_source_object() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='DELETE' OR NEW.archived_at IS NOT NULL OR NEW.is_delete_marker IS TRUE
    OR (NEW.id,NEW.bucket_id,NEW.name,NEW.version) IS DISTINCT FROM (OLD.id,OLD.bucket_id,OLD.name,OLD.version) THEN
    DELETE FROM canvas_private.source_prepares WHERE object_id=OLD.id AND object_key=OLD.name AND object_version=OLD.version::text;
    DELETE FROM canvas_private.verified_sources WHERE object_id=OLD.id AND object_key=OLD.name AND object_version=OLD.version::text;
  END IF;
  RETURN NULL;
END; $$;
REVOKE ALL ON FUNCTION canvas_private.retire_source_object() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER canvas_retire_source AFTER DELETE OR UPDATE OF id,bucket_id,name,version,archived_at,is_delete_marker ON storage.objects
  FOR EACH ROW WHEN (OLD.bucket_id='canvas-sources') EXECUTE FUNCTION canvas_private.retire_source_object();

-- A profile change, a new revision or a clone must NOT turn an ambiguous
-- provider acceptance into fresh billable work on the same immutable window.
-- The claim/live_job protocol serializes workers per site. Do not delete these
-- markers or rotate the source's asset identity as a retry mechanism.
CREATE FUNCTION canvas_private.guard_uncertain_window() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.status='dispatching' AND EXISTS(SELECT FROM canvas_private.media_jobs target
    JOIN canvas_private.media_jobs prev USING(site_id,asset_id,digest) JOIN canvas_private.media_windows w ON w.job_id=prev.id
    WHERE target.id=NEW.job_id AND prev.id<>NEW.job_id AND w.status IN ('unknown','dispatching')
    AND NEW.from_ms<w.to_ms AND NEW.to_ms>w.from_ms) THEN
    -- Abort the entire admission RPC, including a platform debit made earlier
    -- in the same transaction. The worker handles this known denial separately.
    RAISE EXCEPTION USING ERRCODE='CV003',MESSAGE='previous_outcome_unknown';
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION canvas_private.guard_uncertain_window() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER guard_canvas_window BEFORE INSERT ON canvas_private.media_windows FOR EACH ROW EXECUTE FUNCTION canvas_private.guard_uncertain_window();
CREATE OR REPLACE FUNCTION public.canvas_media_halt(p_id uuid,p_lease uuid,p_reason text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM 1 FROM canvas_private.media_jobs WHERE (id,lease,status)=(p_id,p_lease,'processing') FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE canvas_private.media_windows SET status='unknown' WHERE job_id=p_id AND status='dispatching';
  IF FOUND OR p_reason='unknown_outcome' THEN PERFORM canvas_private.stop_job(p_id,'blocked','unknown_outcome');
  ELSIF p_reason IN ('policy_disabled','route_changed','provider_unavailable') THEN PERFORM canvas_private.stop_job(p_id,'blocked',p_reason);
  ELSE PERFORM canvas_private.stop_job(p_id,'failed','source_unavailable'); END IF;
  RETURN true;
END; $$;
NOTIFY pgrst,'reload schema';
COMMIT;