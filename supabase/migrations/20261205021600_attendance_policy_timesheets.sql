BEGIN;
SET LOCAL lock_timeout='5s';
-- An approved correction can reorder the timeline. A remote or rotating
-- checkout only authorizes closing its original entry, not a different entry
-- newly adjacent after that reorder. Leave both rows as incidents instead.
CREATE OR REPLACE FUNCTION attendance_private.time_rows(s uuid,e uuid)
RETURNS TABLE(location_id uuid,work_date date,start_source_id uuid,end_source_id uuid,start_correction_id uuid,end_correction_id uuid,
  start_at timestamptz,end_at timestamptz,time_zone text,minutes integer,issue text)
LANGUAGE sql STABLE SET search_path='' AS $$
WITH events AS (
  SELECT p.id,p.location_id,p.action,coalesce(c.proposed_at,p.recorded_at) AS at_time,p.time_zone,c.id AS fix,
    CASE WHEN p.channel='remote_web' OR p.scan_location_id<>p.location_id THEN p.opening_id END AS required_opening
  FROM public.attendance_punches p LEFT JOIN public.attendance_corrections c ON c.punch_id=p.id AND c.status='approved'
  WHERE p.site_id=s AND p.employee_id=e
  UNION ALL
  SELECT c.id,c.location_id,c.action,c.proposed_at,coalesce((SELECT ps.time_zone FROM public.attendance_sign_policies ps
    WHERE ps.site_id=s AND ps.location_id=c.location_id AND ps.configured_at<=c.proposed_at ORDER BY ps.version DESC LIMIT 1),'UTC'),c.id,NULL::uuid
  FROM public.attendance_corrections c WHERE c.site_id=s AND c.employee_id=e AND c.status='approved' AND c.punch_id IS NULL
), windowed AS (
  SELECT v.*,lag(action) OVER w AS prev,lead(action) OVER w AS following,lead(action,2) OVER w AS later,
    lead(required_opening) OVER w AS next_required_opening,lead(id) OVER w AS next_id,lead(location_id) OVER w AS next_branch,lead(fix) OVER w AS next_fix,
    lag(at_time) OVER w AS prev_at,lead(at_time) OVER w AS next_at,lead(at_time,2) OVER w AS later_at
  FROM events v WINDOW w AS (ORDER BY at_time,id)
), paired AS (
  SELECT *,coalesce(action='in' AND following='out' AND prev IS DISTINCT FROM 'in' AND later IS DISTINCT FROM 'out'
    AND prev_at IS DISTINCT FROM at_time AND at_time<next_at AND later_at IS DISTINCT FROM next_at AND next_branch=location_id
    AND (next_required_opening IS NULL OR next_required_opening=id),false) AS ok
  FROM windowed
), marked AS (SELECT *,lag(ok) OVER (ORDER BY at_time,id) AS consumed FROM paired)
SELECT location_id,(at_time AT TIME ZONE time_zone)::date,id,CASE WHEN ok THEN next_id END,fix,CASE WHEN ok THEN next_fix END,
  at_time,CASE WHEN ok THEN next_at END,time_zone,CASE WHEN ok THEN round(extract(epoch FROM next_at-at_time)/60)::integer END,
  CASE WHEN ok THEN NULL WHEN action='in' AND following IS NULL THEN 'Open clock-in'
    WHEN action='out' THEN 'Unmatched or ambiguous clock-out' ELSE 'Unmatched or ambiguous clock-in' END
FROM marked WHERE consumed IS NOT TRUE ORDER BY at_time,id
$$;

COMMIT;
