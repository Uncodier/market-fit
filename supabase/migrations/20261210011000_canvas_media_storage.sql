BEGIN;
SET LOCAL lock_timeout='5s';

-- The command writer is privileged, but its source lookup must see EXACTLY
-- the rows the actor can see (including future restrictive asset policies).
CREATE ROLE canvas_source_reader NOLOGIN NOSUPERUSER NOBYPASSRLS INHERIT;
GRANT authenticated TO canvas_source_reader;
GRANT canvas_source_reader TO postgres;
GRANT CREATE ON SCHEMA canvas_private TO canvas_source_reader;
CREATE FUNCTION canvas_private.visible_source(p_site uuid,p_asset uuid) RETURNS TABLE
  (object_key text, object_id uuid, object_version text, digest text, mime text, bytes integer, author uuid, upload_allowed boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' SET row_security=on AS $$
  SELECT o.name,o.id,o.version::text,split_part(split_part(o.name,'/',3),'.',1),
    a.file_type,a.file_size::int,a.user_id,a.user_id=auth.uid() AND canvas_private.source_access(p_site,'insert')
    FROM public.assets a JOIN storage.objects o ON
    o.bucket_id='canvas-sources' AND a.file_path='canvas-sources/'||o.name
  WHERE (a.site_id,a.id)=(p_site,p_asset) AND a.is_public IS FALSE AND o.owner_id=a.user_id::text
    AND o.archived_at IS NULL AND o.is_delete_marker IS FALSE
    AND canvas_private.source_access(p_site,'select')
    AND o.name ~ ('^'||p_site::text||'/'||p_asset::text||'/[0-9a-f]{64}\.[a-z0-9]{1,8}$')
    AND length(o.version::text) BETWEEN 1 AND 200 AND a.file_size BETWEEN 1 AND 104857600
    AND o.metadata->>'size'=a.file_size::text AND o.metadata->>'mimetype'=a.file_type;
$$;
ALTER FUNCTION canvas_private.visible_source(uuid,uuid) OWNER TO canvas_source_reader;
REVOKE CREATE ON SCHEMA canvas_private FROM canvas_source_reader;
REVOKE ALL ON FUNCTION canvas_private.visible_source(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE canvas_private.verified_sources (
  site_id uuid NOT NULL REFERENCES public.sites ON DELETE CASCADE, asset_id uuid NOT NULL REFERENCES public.assets ON DELETE CASCADE,
  digest text NOT NULL, mime text NOT NULL, bytes int NOT NULL CHECK(bytes BETWEEN 1 AND 104857600),
  object_key text NOT NULL, object_id uuid NOT NULL, object_version text NOT NULL, uploader uuid NOT NULL, PRIMARY KEY(site_id,asset_id,digest)
);
-- One expiring slot per existing asset, never a read grant. Asset deletion
-- removes it. Neither a user nor the byte attester can publish a source alone.
CREATE TABLE canvas_private.source_prepares (
  asset_id uuid PRIMARY KEY REFERENCES public.assets ON DELETE CASCADE,
  site_id uuid NOT NULL, actor uuid NOT NULL, digest text NOT NULL, mime text NOT NULL,
  bytes int NOT NULL, object_key text NOT NULL, object_id uuid NOT NULL, object_version text NOT NULL,
  expires_at timestamptz NOT NULL, attested boolean NOT NULL DEFAULT false
);
ALTER TABLE canvas_private.source_prepares ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON canvas_private.source_prepares FROM PUBLIC,anon,authenticated,service_role;

-- Read the gateway-installed context; never construct one. A dedicated JWT
-- role carrying a sub (even the right sub) is not an authenticated user call.
CREATE FUNCTION canvas_private.is_request_actor(p_actor uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT (current_setting('role',true)='authenticated' AND auth.jwt()->>'role'='authenticated'
    AND auth.uid()=p_actor AND auth.jwt()->>'sub'=p_actor::text
    AND coalesce(auth.jwt()->>'is_anonymous','false')='false') IS TRUE;
$$;
REVOKE ALL ON FUNCTION canvas_private.is_request_actor(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Serialize publication with Storage retirement. Only lock an exact generation
-- discovered through actor RLS or the actor's own prepared slot. Never expose
-- the underlying row or give the RLS reader UPDATE privileges for row locks.
CREATE FUNCTION canvas_private.lock_live_source(k text,i uuid,v text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path='' SET lock_timeout='3s' AS $$
BEGIN
  PERFORM FROM storage.objects o WHERE o.bucket_id='canvas-sources' AND o.id=i AND o.name=k
    AND o.version=v AND o.archived_at IS NULL AND o.is_delete_marker IS FALSE FOR SHARE;
  RETURN FOUND;
END; $$;
REVOKE ALL ON FUNCTION canvas_private.lock_live_source(text,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.canvas_source_generation(p_site_id uuid,p_asset_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE src record; actor uuid:=auth.uid();
BEGIN
  IF NOT canvas_private.is_request_actor(actor) THEN RETURN NULL; END IF;
  SELECT * INTO src FROM canvas_private.visible_source(p_site_id,p_asset_id)
    WHERE author=actor AND upload_allowed;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF NOT canvas_private.lock_live_source(src.object_key,src.object_id,src.object_version) THEN RETURN NULL; END IF;
  INSERT INTO canvas_private.source_prepares(asset_id,site_id,actor,digest,mime,bytes,object_key,object_id,object_version,expires_at)
    VALUES(p_asset_id,p_site_id,actor,src.digest,src.mime,src.bytes,src.object_key,src.object_id,src.object_version,clock_timestamp()+interval '2 minutes')
    ON CONFLICT (asset_id) DO UPDATE SET (site_id,actor,digest,mime,bytes,object_key,object_id,object_version,expires_at,attested)=
      (excluded.site_id,excluded.actor,excluded.digest,excluded.mime,excluded.bytes,excluded.object_key,excluded.object_id,excluded.object_version,excluded.expires_at,false);
  RETURN jsonb_build_object('id',src.object_id,'version',src.object_version);
END; $$;
REVOKE ALL ON FUNCTION public.canvas_source_generation(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.canvas_source_generation(uuid,uuid) TO authenticated;
CREATE FUNCTION public.canvas_attest_source(p_actor uuid,p_site_id uuid,p_asset_id uuid,p_digest text,p_mime text,p_size int,p_object uuid,p_generation text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  -- p_actor identifies the slot; it confers no authority. This role attests
  -- only the exact bytes/generation already observed through the user session.
  UPDATE canvas_private.source_prepares SET attested=true WHERE expires_at>clock_timestamp()
    AND (site_id,asset_id,actor,digest,mime,bytes,object_id,object_version)=
        (p_site_id,p_asset_id,p_actor,p_digest,p_mime,p_size,p_object,p_generation);
  RETURN FOUND;
END; $$;
REVOKE ALL ON FUNCTION public.canvas_attest_source(uuid,uuid,uuid,text,text,int,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
-- 14600 grants only the dedicated attester. Keep the RPC closed until then.

-- Only this authenticated step publishes a source. Re-evaluate current user
-- RLS and both owners after the byte read, not a cached authorization verdict.
CREATE FUNCTION public.canvas_verify_source(p_site_id uuid,p_asset_id uuid,p_object uuid,p_generation text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE slot canvas_private.source_prepares; actor_id uuid:=auth.uid();
BEGIN
  IF NOT canvas_private.is_request_actor(actor_id) THEN RETURN false; END IF;
  -- Lock order is Storage object, then prepare, then verified row, as in retirement.
  SELECT * INTO slot FROM canvas_private.source_prepares WHERE asset_id=p_asset_id AND site_id=p_site_id
    AND actor=actor_id AND object_id=p_object AND object_version=p_generation AND attested AND expires_at>clock_timestamp();
  IF NOT FOUND OR NOT canvas_private.lock_live_source(slot.object_key,p_object,p_generation) THEN RETURN false; END IF;
  DELETE FROM canvas_private.source_prepares WHERE attested AND expires_at>clock_timestamp()
    AND (site_id,asset_id,actor,object_id,object_version)=(p_site_id,p_asset_id,actor_id,p_object,p_generation)
    RETURNING * INTO slot;
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT EXISTS(SELECT FROM canvas_private.visible_source(p_site_id,p_asset_id) s WHERE s.upload_allowed
    AND (s.author,s.digest,s.mime,s.bytes,s.object_key,s.object_id,s.object_version)=
        (actor_id,slot.digest,slot.mime,slot.bytes,slot.object_key,slot.object_id,slot.object_version)) THEN RETURN false; END IF;
  INSERT INTO canvas_private.verified_sources(site_id,asset_id,digest,mime,bytes,object_key,object_id,object_version,uploader)
    VALUES(slot.site_id,slot.asset_id,slot.digest,slot.mime,slot.bytes,slot.object_key,slot.object_id,slot.object_version,actor_id)
    ON CONFLICT DO NOTHING;
  RETURN EXISTS(SELECT FROM canvas_private.verified_sources s WHERE (s.site_id,s.asset_id,s.digest,s.mime,s.bytes,s.object_key,s.object_id,s.object_version,s.uploader)=
    (p_site_id,p_asset_id,slot.digest,slot.mime,slot.bytes,slot.object_key,p_object,p_generation,actor_id));
END; $$;
REVOKE ALL ON FUNCTION public.canvas_verify_source(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.canvas_verify_source(uuid,uuid,uuid,text) TO authenticated;

CREATE FUNCTION canvas_private.checked_source(p_site uuid,p_asset uuid) RETURNS SETOF canvas_private.verified_sources
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT s.* FROM canvas_private.visible_source(p_site,p_asset) a JOIN canvas_private.verified_sources s ON
    (s.site_id,s.asset_id,s.digest,s.object_key,s.object_id,s.object_version,s.mime,s.bytes)=
    (p_site,p_asset,a.digest,a.object_key,a.object_id,a.object_version,a.mime,a.bytes) AND s.uploader=a.author;
$$;
CREATE TABLE canvas_private.canvas_revision_assets (
  site_id uuid NOT NULL,canvas_id uuid NOT NULL,version int NOT NULL,asset_id uuid NOT NULL,digest text NOT NULL,object_id uuid NOT NULL,object_version text NOT NULL,
  PRIMARY KEY(canvas_id,version,asset_id), FOREIGN KEY(site_id,canvas_id,version) REFERENCES public.canvas_versions(site_id,canvas_id,version) ON DELETE CASCADE
  -- A pin outlives erasure of the authorized bytes. It never rebinds to a subsequent object.
);
CREATE TABLE canvas_private.media_policies (
  site_id uuid PRIMARY KEY REFERENCES public.sites ON DELETE CASCADE, payer text NOT NULL CHECK(payer IN ('platform','customer')),
  model text NOT NULL CHECK(model ~ '^[A-Za-z0-9._/-]{1,128}$'),connection_id uuid,policy_version int,credential_version int,
  daily_windows int NOT NULL CHECK(daily_windows BETWEEN 1 AND 240), expires_at timestamptz NOT NULL,
  CHECK((payer='platform' AND connection_id IS NULL AND policy_version IS NULL AND credential_version IS NULL) OR
    (payer='customer' AND connection_id IS NOT NULL AND policy_version>0 AND credential_version>0 AND policy_version IS NOT NULL AND credential_version IS NOT NULL))
);
CREATE FUNCTION canvas_private.processing_profile(p_site uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT coalesce((SELECT jsonb_strip_nulls(jsonb_build_object('payer',payer,'model',model,'connectionId',connection_id,
    'policyVersion',policy_version,'credentialVersion',credential_version)) FROM canvas_private.media_policies WHERE site_id=p_site AND expires_at>now()),'{"payer":"none"}');
$$;
CREATE TABLE canvas_private.media_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL, asset_id uuid NOT NULL,digest text NOT NULL,
  actor uuid NOT NULL,canvas_id uuid NOT NULL,version int NOT NULL,
  pipeline int NOT NULL DEFAULT 1 CHECK(pipeline=1),profile jsonb NOT NULL,
  status text NOT NULL CHECK(status IN ('queued','processing','ready','partial','failed','blocked')), reason text,
  duration int CHECK(duration BETWEEN 1 AND 7200000),has_audio boolean,has_video boolean,frames_ok boolean,
  lease uuid,expires timestamptz, attempts int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(site_id,asset_id,digest,pipeline,profile),
  FOREIGN KEY(site_id,asset_id,digest) REFERENCES canvas_private.verified_sources ON DELETE CASCADE,
  FOREIGN KEY(site_id,canvas_id,version) REFERENCES public.canvas_versions(site_id,canvas_id,version) ON DELETE CASCADE
);
CREATE INDEX canvas_media_pending ON canvas_private.media_jobs(created_at,id) WHERE status IN ('queued','processing');
CREATE UNIQUE INDEX canvas_media_one_worker_per_site ON canvas_private.media_jobs(site_id) WHERE status='processing';
CREATE TABLE canvas_private.media_layers (
  canvas_id uuid NOT NULL, version int NOT NULL,layer_id text NOT NULL,asset_id uuid NOT NULL,job_id uuid REFERENCES canvas_private.media_jobs ON DELETE SET NULL,
  clip_in int NOT NULL,clip_out int NOT NULL,media_offset int NOT NULL,
  PRIMARY KEY(canvas_id,version,layer_id), FOREIGN KEY(canvas_id,version,asset_id) REFERENCES canvas_private.canvas_revision_assets ON DELETE CASCADE
);
CREATE TABLE canvas_private.media_windows (
  job_id uuid NOT NULL REFERENCES canvas_private.media_jobs ON DELETE CASCADE,from_ms int NOT NULL,to_ms int NOT NULL,
  operation_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(), status text NOT NULL CHECK(status IN ('dispatching','complete','silent','unknown')),
  PRIMARY KEY(job_id,from_ms), CHECK(from_ms>=0 AND to_ms>from_ms AND to_ms-from_ms<=30000)
);
CREATE TABLE canvas_private.media_refs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid NOT NULL REFERENCES canvas_private.media_jobs ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('transcript','topic','frame')), from_ms int NOT NULL,to_ms int NOT NULL,
  excerpt text CHECK(length(excerpt) BETWEEN 1 AND 12000),width int CHECK(width BETWEEN 1 AND 768),height int CHECK(height BETWEEN 1 AND 768),
  jpeg bytea CHECK(octet_length(jpeg) BETWEEN 4 AND 1048576), UNIQUE(job_id,from_ms,kind),
  CHECK((kind='frame' AND width IS NOT NULL AND height IS NOT NULL AND jpeg IS NOT NULL AND excerpt IS NULL AND from_ms=to_ms) OR
    (kind<>'frame' AND excerpt IS NOT NULL AND jpeg IS NULL AND width IS NULL AND height IS NULL AND from_ms<to_ms))
);
CREATE TABLE canvas_private.media_spend(site_id uuid REFERENCES public.sites ON DELETE CASCADE,day date,windows int NOT NULL,PRIMARY KEY(site_id,day));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['verified_sources','canvas_revision_assets','media_policies','media_jobs','media_layers','media_windows','media_refs','media_spend'] LOOP
  EXECUTE format('ALTER TABLE canvas_private.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON canvas_private.%I FROM PUBLIC,anon,authenticated,service_role',t);
END LOOP; END; $$;
REVOKE ALL ON FUNCTION canvas_private.checked_source(uuid,uuid),canvas_private.processing_profile(uuid) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;