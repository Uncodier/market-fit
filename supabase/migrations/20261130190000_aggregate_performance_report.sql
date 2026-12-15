BEGIN;

-- Atomic, bounded installation: a busy/large table aborts the whole migration.
-- This non-concurrent index briefly blocks writers. Apply in an approved quiet
-- window; on timeout roll back and retry, never increase lock waits blindly.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
CREATE INDEX IF NOT EXISTS conversations_site_created_at_performance_idx
  ON public.conversations (site_id, created_at);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_index i
    JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
    JOIN pg_catalog.pg_am a ON a.oid = c.relam
    WHERE i.indexrelid = 'public.conversations_site_created_at_performance_idx'::regclass
      AND i.indrelid = 'public.conversations'::regclass AND a.amname = 'btree'
      AND i.indisvalid AND i.indisready AND NOT i.indisunique
      AND i.indnkeyatts = 2 AND i.indnatts = 2
      AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indoption::text = '0 0'
      AND pg_catalog.pg_get_indexdef(i.indexrelid, 1, true) = 'site_id'
      AND pg_catalog.pg_get_indexdef(i.indexrelid, 2, true) = 'created_at'
  ) THEN
    RAISE EXCEPTION 'Incompatible conversations_site_created_at_performance_idx; inspect schema drift before retrying';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.read_performance_report(
  p_site_id uuid,
  p_start timestamptz,
  p_end timestamptz,
  p_segment_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
-- Interval arithmetic must represent elapsed time, not session-local DST days.
SET timezone = 'UTC'
AS $$
DECLARE
  v_previous_start timestamptz;
  v_previous_end timestamptz;
  v_result jsonb;
  v_zero jsonb := '{"leadsCreated":0,"conversations":0,"engagement":0,"tasks":0,"meetings":0,"sales":0,"contacted":0}'::jsonb;
BEGIN
  IF p_site_id IS NULL OR p_start IS NULL OR p_end IS NULL
     OR NOT pg_catalog.isfinite(p_start) OR NOT pg_catalog.isfinite(p_end)
     OR p_end < p_start THEN
    RAISE EXCEPTION 'A site and finite ordered report dates are required' USING ERRCODE = '22023';
  END IF;
  -- Compare epochs before subtracting timestamps, including extreme valid dates.
  IF EXTRACT(EPOCH FROM p_end) - EXTRACT(EPOCH FROM p_start) > 3660 * 86400::bigint THEN
    RAISE EXCEPTION 'Report span exceeds 3660 days' USING ERRCODE = '22023';
  END IF;
  BEGIN
    -- Exact legacy JavaScript comparison: inclusive bounds with a 1 ms offset.
    v_previous_end := p_start - interval '1 millisecond';
    v_previous_start := v_previous_end - (p_end - p_start);
  EXCEPTION WHEN datetime_field_overflow THEN
    RAISE EXCEPTION 'Previous report period is out of range' USING ERRCODE = '22023';
  END;

  WITH periods(period, starts_at, ends_at) AS (
    VALUES ('current'::text, p_start, p_end), ('previous', v_previous_start, v_previous_end)
  ), row_events AS (
    SELECT p.period, (l.created_at AT TIME ZONE 'UTC')::date AS day, 'leadsCreated'::text AS metric
    FROM public.leads l
    JOIN periods p ON l.created_at BETWEEN p.starts_at AND p.ends_at
    WHERE l.site_id = p_site_id AND (p_segment_id IS NULL OR l.segment_id = p_segment_id)
    UNION ALL
    SELECT p.period, (c.created_at AT TIME ZONE 'UTC')::date, 'conversations'
    FROM public.conversations c
    LEFT JOIN public.leads l ON l.id = c.lead_id AND l.site_id = c.site_id
    JOIN periods p ON c.created_at BETWEEN p.starts_at AND p.ends_at
    WHERE c.site_id = p_site_id AND (c.lead_id IS NULL OR l.id IS NOT NULL)
      AND (p_segment_id IS NULL OR l.segment_id = p_segment_id)
    UNION ALL
    SELECT p.period, (t.created_at AT TIME ZONE 'UTC')::date, 'tasks'
    FROM public.tasks t
    LEFT JOIN public.leads l ON l.id = t.lead_id AND l.site_id = t.site_id
    JOIN periods p ON t.created_at BETWEEN p.starts_at AND p.ends_at
    WHERE t.site_id = p_site_id AND (t.lead_id IS NULL OR l.id IS NOT NULL)
      AND (p_segment_id IS NULL OR l.segment_id = p_segment_id)
    UNION ALL
    SELECT p.period, (t.scheduled_date AT TIME ZONE 'UTC')::date, 'meetings'
    FROM public.tasks t
    LEFT JOIN public.leads l ON l.id = t.lead_id AND l.site_id = t.site_id
    JOIN periods p ON t.scheduled_date BETWEEN p.starts_at AND p.ends_at
    WHERE t.site_id = p_site_id AND (t.lead_id IS NULL OR l.id IS NOT NULL)
      AND (p_segment_id IS NULL OR l.segment_id = p_segment_id)
      AND (t.type IN ('call', 'meeting', 'website_visit', 'demo', 'onboarding') OR t.stage = 'consideration')
    UNION ALL
    SELECT p.period, (s.created_at AT TIME ZONE 'UTC')::date, 'sales'
    FROM public.sales s
    JOIN periods p ON s.created_at BETWEEN p.starts_at AND p.ends_at
    WHERE s.site_id = p_site_id AND (p_segment_id IS NULL OR s.segment_id = p_segment_id)
  ), message_lead_days AS MATERIALIZED (
    -- One shared message scan for contacted, engagement and daily engagement.
    -- Messages have no site_id: both conversation and lead must belong here.
    SELECT p.period, (m.created_at AT TIME ZONE 'UTC')::date AS day, l.id AS lead_id,
      pg_catalog.bool_or(m.role = 'user') AS engaged
    FROM public.conversations c
    JOIN public.leads l ON l.id = c.lead_id AND l.site_id = c.site_id
    JOIN public.messages m ON m.conversation_id = c.id
    JOIN periods p ON m.created_at BETWEEN p.starts_at AND p.ends_at
    WHERE c.site_id = p_site_id AND l.site_id = p_site_id
      AND (p_segment_id IS NULL OR l.segment_id = p_segment_id)
    GROUP BY p.period, (m.created_at AT TIME ZONE 'UTC')::date, l.id
  ), message_counts AS (
    SELECT period, day, pg_catalog.count(DISTINCT lead_id) AS contacted,
      pg_catalog.count(DISTINCT lead_id) FILTER (WHERE engaged) AS engagement
    FROM message_lead_days
    GROUP BY GROUPING SETS ((period), (period, day))
  ), counts AS (
    SELECT period, day, metric, pg_catalog.count(*) AS n
    FROM row_events
    GROUP BY GROUPING SETS ((period, metric), (period, metric, day))
    UNION ALL
    SELECT m.period, m.day, v.metric, v.n FROM message_counts m
    CROSS JOIN LATERAL (VALUES ('contacted', m.contacted), ('engagement', m.engagement)) v(metric, n)
  ), packed AS (
    SELECT period, day, pg_catalog.jsonb_object_agg(metric, n) AS metrics
    FROM counts GROUP BY period, day
  ), days AS (
    SELECT (p_start AT TIME ZONE 'UTC')::date + n AS day
    FROM pg_catalog.generate_series(0,
      (p_end AT TIME ZONE 'UTC')::date - (p_start AT TIME ZONE 'UTC')::date) n
  )
  SELECT pg_catalog.jsonb_build_object(
    'current', v_zero || COALESCE((SELECT metrics FROM packed WHERE period = 'current' AND day IS NULL), '{}'::jsonb),
    'previous', v_zero || COALESCE((SELECT metrics FROM packed WHERE period = 'previous' AND day IS NULL), '{}'::jsonb),
    'chartData', (SELECT pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object('date', pg_catalog.to_char(d.day, 'YYYY-MM-DD'))
        || ((v_zero || COALESCE(a.metrics, '{}'::jsonb)) - 'contacted') ORDER BY d.day)
      FROM days d LEFT JOIN packed a ON a.period = 'current' AND a.day = d.day)
  ) INTO v_result;
  RETURN v_result;
END;
$$;

-- Membership and unrestricted-location authorization are mandatory at the API
-- boundary BEFORE creating a service client. No table grants or RLS change here.
REVOKE ALL ON FUNCTION public.read_performance_report(uuid, timestamptz, timestamptz, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_performance_report(uuid, timestamptz, timestamptz, uuid)
  TO service_role;

COMMIT;