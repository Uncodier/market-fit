BEGIN;
SET LOCAL lock_timeout='5s';

-- Before the close guard, an approval could be written after the pay run froze.
-- Recover its evidence into the review queue; never change an existing approval,
-- statement, settlement or ledger entry. Only retain the portion in this run.
WITH late AS (
  SELECT w.site_id,w.run_id,a.employee_id,a.location_id,a.work_date,a.revision,a.approved_by,
    i.id,i.start_source_id,i.end_source_id,i.start_correction_id,i.end_correction_id,i.time_zone,
    greatest(i.start_at,w.lo) AS start_at,least(i.end_at,w.hi) AS end_at,
    round(extract(epoch FROM (least(i.end_at,w.hi)-i.start_at))/60)::integer -
    round(extract(epoch FROM (greatest(i.start_at,w.lo)-i.start_at))/60)::integer AS minutes
  FROM attendance_private.closed_weeks w
  JOIN attendance_private.pay_runs r ON (r.site_id,r.id)=(w.site_id,w.run_id)
  JOIN public.attendance_timesheet_approvals a ON a.site_id=w.site_id AND a.approved_at>=r.closed_at
  JOIN public.attendance_timesheet_intervals i ON i.approval_id=a.id AND i.start_at<w.hi AND i.end_at>w.lo
  WHERE NOT EXISTS (
    SELECT FROM attendance_private.pay_slips p CROSS JOIN LATERAL jsonb_array_elements(p.body->'lines') line
      CROSS JOIN LATERAL jsonb_array_elements(line->'segments') segment
    WHERE (p.site_id,p.run_id,p.employee_id)=(a.site_id,r.id,a.employee_id) AND segment->'evidence'->>'interval_id'=i.id::text
  )
)
INSERT INTO attendance_private.pending_adjustments(site_id,run_id,employee_id,location_id,work_date,revision,recorded_by,evidence)
SELECT site_id,run_id,employee_id,location_id,work_date,revision,approved_by,
  jsonb_agg(jsonb_build_object('start_source_id',start_source_id,'end_source_id',end_source_id,
    'start_correction_id',start_correction_id,'end_correction_id',end_correction_id,'start_at',start_at,'end_at',end_at,
    'time_zone',time_zone,'minutes',minutes) ORDER BY start_at,id)
FROM late GROUP BY site_id,run_id,employee_id,location_id,work_date,revision,approved_by
ON CONFLICT(run_id,employee_id,location_id,work_date,revision) DO NOTHING;
COMMIT;