BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE SCHEMA canvas_private;
REVOKE ALL ON SCHEMA canvas_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA canvas_private TO authenticated;

-- No user-facing setter or implicit enrollment. A trusted DB operator opts in.
CREATE TABLE public.canvas_site_features (
  site_id uuid PRIMARY KEY REFERENCES public.sites(id) ON DELETE CASCADE,
  editor_enabled boolean NOT NULL DEFAULT false,
  assistant_enabled boolean NOT NULL DEFAULT false,
  media_enabled boolean NOT NULL DEFAULT false
);

CREATE TABLE public.canvases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES public.sites(id) ON DELETE CASCADE,
  created_by_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  head_version integer NOT NULL CHECK (head_version >= 1),
  archived_at timestamptz,
  width integer, height integer, duration_ms integer,
  source_canvas_id uuid, source_version integer,
  CHECK ((source_canvas_id IS NULL) = (source_version IS NULL)),
  UNIQUE (site_id,id)
);
CREATE INDEX canvas_active_page ON public.canvases(site_id,updated_at DESC,id DESC) WHERE archived_at IS NULL;
CREATE INDEX canvas_archived_page ON public.canvases(site_id,updated_at DESC,id DESC) WHERE archived_at IS NOT NULL;
CREATE INDEX canvas_creator_page ON public.canvases(site_id,created_by_user_id,updated_at DESC,id DESC);

CREATE TABLE public.canvas_versions (
  site_id uuid NOT NULL, canvas_id uuid NOT NULL, version integer NOT NULL CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(), created_by_user_id uuid NOT NULL,
  producer text NOT NULL CHECK (producer IN ('editor','agent')),
  change_kind text NOT NULL CHECK (change_kind IN
    ('create','replace','patch','rename','clone_version','restore_version','archive','unarchive')),
  summary text CHECK (length(summary) <= 500),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  source_html text NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  bytes integer NOT NULL CHECK (bytes BETWEEN 0 AND 262144),
  width integer, height integer, duration_ms integer,
  runtime_version text, template text,
  PRIMARY KEY (canvas_id,version), UNIQUE (site_id,canvas_id,version),
  FOREIGN KEY (site_id,canvas_id) REFERENCES public.canvases(site_id,id) ON DELETE CASCADE
);
ALTER TABLE public.canvases ADD CONSTRAINT canvas_head_revision FOREIGN KEY (site_id,id,head_version)
  REFERENCES public.canvas_versions(site_id,canvas_id,version) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE public.canvases ADD CONSTRAINT canvas_clone_origin FOREIGN KEY (site_id,source_canvas_id,source_version)
  REFERENCES public.canvas_versions(site_id,canvas_id,version) DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE public.canvas_operations (
  site_id uuid NOT NULL REFERENCES public.sites(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL, operation_id uuid NOT NULL, input_hash bytea NOT NULL CHECK (octet_length(input_hash)=32),
  command text NOT NULL, target_id uuid, result_id uuid, result_version integer,
  outcome jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id,actor_id,operation_id),
  CHECK ((result_id IS NULL) = (result_version IS NULL)),
  FOREIGN KEY (site_id,target_id) REFERENCES public.canvases(site_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (site_id,result_id,result_version) REFERENCES public.canvas_versions(site_id,canvas_id,version)
    DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE canvas_private.site_usage (
  site_id uuid PRIMARY KEY REFERENCES public.sites(id) ON DELETE CASCADE,
  canvas_count integer NOT NULL DEFAULT 0 CHECK (canvas_count BETWEEN 0 AND 10000),
  history_bytes bigint NOT NULL DEFAULT 0 CHECK (history_bytes BETWEEN 0 AND 268435456),
  operation_count integer NOT NULL DEFAULT 0 CHECK (operation_count BETWEEN 0 AND 200000)
);

-- Each helper derives the actor from verified claims. Mirrors the current site
-- role/license and screen rules; an unscoped resource cannot satisfy a branch ACL.
CREATE FUNCTION canvas_private.site_visible(p_site_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND coalesce(auth.jwt()->>'is_anonymous','false') = 'false'
    -- A fixed MVCC snapshot could retain an already-revoked membership/rollout.
    AND current_setting('transaction_isolation')='read committed'
    AND public.current_user_site_role(p_site_id) IN ('owner','admin','collaborator','marketing')
    AND public.user_can(p_site_id,'select') IS TRUE
    AND public.current_user_has_site_location_restrictions(p_site_id) IS FALSE
    AND EXISTS (SELECT FROM public.sites s WHERE s.id=p_site_id AND s.archived_at IS NULL AND
      (s.user_id=auth.uid() OR EXISTS (SELECT FROM public.site_members m
        WHERE m.site_id=s.id AND m.user_id=auth.uid() AND m.status='active'
          AND m.license_suspended IS FALSE AND public.site_member_has_effective_license(m.id) IS TRUE
          AND (public.current_user_site_role(s.id) IN ('admin','owner') OR NOT ('canvases'=ANY(m.blocked_screens))))));
$$;

CREATE FUNCTION canvas_private.site_can(p_site_id uuid,p_action text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_action IN ('select','insert','update','delete') AND canvas_private.site_visible(p_site_id)
    AND public.user_can(p_site_id,p_action) IS TRUE
    AND EXISTS (SELECT FROM public.canvas_site_features f WHERE f.site_id=p_site_id AND f.editor_enabled);
$$;

CREATE FUNCTION canvas_private.creator_visible(p_site_id uuid,p_creator uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_creator=auth.uid() OR public.current_user_site_role(p_site_id)='owner'
    OR EXISTS (SELECT FROM public.site_members m WHERE m.site_id=p_site_id AND m.user_id=auth.uid()
      AND m.status='active' AND m.restrict_to_assigned_only IS FALSE);
$$;

CREATE FUNCTION canvas_private.can_row(p_site_id uuid,p_canvas_id uuid,p_action text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT canvas_private.site_can(p_site_id,p_action) AND EXISTS (SELECT FROM public.canvases c
    WHERE (c.site_id,c.id)=(p_site_id,p_canvas_id) AND canvas_private.creator_visible(c.site_id,c.created_by_user_id));
$$;

ALTER TABLE public.canvas_site_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canvases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canvas_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canvas_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE canvas_private.site_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.canvas_site_features,public.canvases,public.canvas_versions,public.canvas_operations,
  canvas_private.site_usage FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA canvas_private FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION canvas_private.site_visible(uuid),canvas_private.can_row(uuid,uuid,text) TO authenticated;
CREATE POLICY canvas_feature_read ON public.canvas_site_features FOR SELECT TO authenticated
  USING (canvas_private.site_visible(site_id));
CREATE POLICY canvas_read ON public.canvases FOR SELECT TO authenticated
  USING (canvas_private.can_row(site_id,id,'select'));
CREATE POLICY canvas_version_read ON public.canvas_versions FOR SELECT TO authenticated
  USING (canvas_private.can_row(site_id,canvas_id,'select'));
GRANT SELECT ON public.canvas_site_features,public.canvas_versions TO authenticated;
-- Provenance could disclose the ID of a now-invisible source. Do not grant it.
GRANT SELECT (site_id,id,created_by_user_id,created_at,updated_at,title,head_version,archived_at,width,height,duration_ms)
  ON public.canvases TO authenticated;
-- No table privilege at all on the journal; reconciliation rechecks the source,
-- destination AND current command capability and never returns inputs or hashes.

CREATE FUNCTION public.read_canvas_features(p_site_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT coalesce((SELECT jsonb_build_object('editor',editor_enabled,'assistant',editor_enabled AND assistant_enabled,
    'media',editor_enabled AND media_enabled) FROM public.canvas_site_features WHERE site_id=p_site_id
    AND canvas_private.site_visible(p_site_id)),
    '{"editor":false,"assistant":false,"media":false}'::jsonb);
$$;
REVOKE ALL ON FUNCTION public.read_canvas_features(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.read_canvas_features(uuid) TO authenticated;
COMMIT;