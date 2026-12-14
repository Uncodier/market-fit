BEGIN;
SET LOCAL lock_timeout='5s';
CREATE FUNCTION public.canvas_asset_pin(p_site_id uuid,p_canvas_id uuid,p_version int,p_asset_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT coalesce((SELECT jsonb_build_object('digest',s.digest,'bytes',s.bytes,'mime',s.mime,'ext',split_part(split_part(s.object_key,'/',3),'.',2))
    FROM canvas_private.canvas_revision_assets r JOIN canvas_private.checked_source(p_site_id,p_asset_id) s ON (s.digest,s.object_id,s.object_version)=(r.digest,r.object_id,r.object_version)
    WHERE (r.site_id,r.canvas_id,r.version,r.asset_id)=(p_site_id,p_canvas_id,p_version,p_asset_id) AND canvas_private.can_row(p_site_id,p_canvas_id,'select')),
    canvas_private.failure('not_found'));
$$;
CREATE FUNCTION canvas_private.read_layer(p_site uuid,p_canvas uuid,p_version int,p_layer text) RETURNS SETOF canvas_private.media_layers
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT l.* FROM canvas_private.media_layers l JOIN canvas_private.canvas_revision_assets r USING(canvas_id,version,asset_id)
    JOIN canvas_private.checked_source(p_site,l.asset_id) s ON (s.digest,s.object_id,s.object_version)=(r.digest,r.object_id,r.object_version)
    WHERE (r.site_id,l.canvas_id,l.version,l.layer_id)=(p_site,p_canvas,p_version,p_layer) AND canvas_private.can_row(p_site,p_canvas,'select')
    AND EXISTS(SELECT FROM public.canvas_site_features f WHERE f.site_id=p_site AND f.editor_enabled AND f.media_enabled);
$$;
CREATE FUNCTION public.canvas_media_references(p_site_id uuid,p_canvas_id uuid,p_version int,p_layer_id text,p_from_ms int DEFAULT NULL,p_to_ms int DEFAULT NULL,p_cursor text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE l canvas_private.media_layers;j canvas_private.media_jobs;lo int;hi int;shift int;after_ms int:=-1;after_id uuid;items jsonb;c text;cov jsonb;
BEGIN
  IF length(p_layer_id)>128 OR p_from_ms NOT BETWEEN 0 AND 7200000 OR p_to_ms NOT BETWEEN 0 AND 7200000 OR p_from_ms>=p_to_ms THEN RETURN canvas_private.failure('invalid_input'); END IF;
  SELECT * INTO l FROM canvas_private.read_layer(p_site_id,p_canvas_id,p_version,p_layer_id);
  IF NOT FOUND THEN RETURN canvas_private.failure('not_found'); END IF;
  SELECT * INTO j FROM canvas_private.media_jobs WHERE id=l.job_id;
  shift:=l.clip_in-l.media_offset;lo:=greatest(l.clip_in,p_from_ms)-shift;hi:=least(l.clip_out,coalesce(p_to_ms,l.clip_out))-shift;
  IF p_cursor IS NOT NULL THEN
    IF p_cursor!~'^[0-9]{1,7}:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN canvas_private.failure('invalid_input'); END IF;
    after_ms:=split_part(p_cursor,':',1)::int;after_id:=split_part(p_cursor,':',2)::uuid;
  END IF;
  WITH candidates AS MATERIALIZED (SELECT * FROM canvas_private.media_refs r WHERE r.job_id=l.job_id AND hi>lo
    AND (r.from_ms,r.id)>(after_ms,after_id) AND r.from_ms<hi AND (CASE WHEN r.kind='frame' THEN r.from_ms>=lo ELSE r.to_ms>lo END)
    ORDER BY r.from_ms,r.id LIMIT 25), page AS (SELECT * FROM candidates ORDER BY from_ms,id LIMIT 24)
  SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('kind',kind,'id',id,'source_from_ms',greatest(lo,from_ms),
    'source_to_ms',least(hi,to_ms),'timeline_from_ms',greatest(lo,from_ms)+shift,'timeline_to_ms',least(hi,to_ms)+shift,
    'window_from_ms',CASE WHEN kind<>'frame' THEN from_ms END,'window_to_ms',CASE WHEN kind<>'frame' THEN to_ms END,
    'text',left(excerpt,CASE WHEN kind='topic' THEN 400 ELSE 750 END),'width',width,'height',height)) ORDER BY from_ms,id),'[]'),
    CASE WHEN (SELECT count(*) FROM candidates)=25 THEN (SELECT from_ms||':'||id FROM page ORDER BY from_ms DESC,id DESC LIMIT 1) END
    INTO items,c FROM page;
  -- Timeline coverage of confirmed speech windows only, not a claim that the
  -- source was visually watched between JPEGs. Collapse adjacent intervals.
  WITH b AS (SELECT from_ms,to_ms,from_ms-lag(to_ms,1,-1) OVER(ORDER BY from_ms) AS gap FROM canvas_private.media_windows
    WHERE job_id=l.job_id AND status IN ('complete','silent') AND from_ms<hi AND to_ms>lo AND hi>lo),
    groups AS (SELECT *,count(*) FILTER(WHERE gap<>0) OVER(ORDER BY from_ms) AS g FROM b),
    spans AS (SELECT greatest(lo,min(from_ms))+shift AS a,least(hi,max(to_ms))+shift AS b FROM groups GROUP BY g ORDER BY min(from_ms) LIMIT 32)
    SELECT coalesce(jsonb_agg(jsonb_build_object('from_ms',a,'to_ms',b) ORDER BY a),'[]') INTO cov FROM spans;
  RETURN jsonb_build_object('status',coalesce(j.status,'blocked'),'reason',CASE WHEN j.id IS NULL THEN 'policy_disabled' ELSE j.reason END,
    'audio',CASE WHEN j.has_audio=false THEN 'no_audio' WHEN j.has_audio=true THEN 'present' ELSE 'unknown' END,
    'coverage',cov,'items',items,'next_cursor',c);
END; $$;
CREATE FUNCTION public.canvas_media_frame(p_site_id uuid,p_canvas_id uuid,p_version int,p_layer_id text,p_reference_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT coalesce((SELECT jsonb_build_object('jpeg',replace(encode(r.jpeg,'base64'),chr(10),''),'sha256',encode(sha256(r.jpeg),'hex'),'width',r.width,'height',r.height)
    FROM canvas_private.read_layer(p_site_id,p_canvas_id,p_version,p_layer_id) l JOIN canvas_private.media_refs r ON r.job_id=l.job_id
    WHERE r.id=p_reference_id AND r.kind='frame' AND r.from_ms>=l.media_offset AND r.from_ms<l.media_offset+l.clip_out-l.clip_in),canvas_private.failure('not_found'));
$$;
REVOKE ALL ON FUNCTION public.canvas_asset_pin(uuid,uuid,int,uuid),canvas_private.read_layer(uuid,uuid,int,text),public.canvas_media_references(uuid,uuid,int,text,int,int,text),public.canvas_media_frame(uuid,uuid,int,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.canvas_asset_pin(uuid,uuid,int,uuid),public.canvas_media_references(uuid,uuid,int,text,int,int,text),public.canvas_media_frame(uuid,uuid,int,text,uuid) TO authenticated;
COMMIT;