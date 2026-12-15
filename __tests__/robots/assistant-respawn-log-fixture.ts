import { day, type Shape, stale } from './assistant-respawn-queries'

const old = '2026-11-15T12:00:00.000Z'
const fresh = '2026-12-15T11:45:00.001Z'
type Fields = Record<string, unknown>
type Example = { r?: Fields; x?: Fields; d?: Fields; created?: string; trusted?: boolean; type?: string; noDetails?: boolean }
type Membership = 'all' | 'none' | Shape[]
const stranded: Shape[] = ['main-stranded', 'branch-stranded']
const gear: Shape[] = ['main-gear', 'branch-gear']
const branch: Shape[] = ['branch-gear', 'branch-stranded']

// ->> coerces booleans and maps JSON null to SQL NULL; -> retains JSONB type
// ordering (null and strings sort before numbers). Omitted fields really are
// absent. These are prefilter results, NOT assertions that a claim succeeds.
const cases: [string, Example, Membership][] = [
  ['threshold', { created: day, r: { lastActivityAt: stale, retryNotBefore: stale } }, 'all'],
  ['old/recent-activity', { created: old }, branch],
  ['old/recent-retry', { created: '2026-11-14T12:00:00.000Z', r: { lastActivityAt: old, retryNotBefore: day } }, branch],
  ['old/no-recent-signal', { created: old, r: { lastActivityAt: old } }, 'none'],
  ['future-retry', { r: { retryNotBefore: fresh } }, ['main-gear', 'main-stranded']],
  ['fresh-activity', { r: { lastActivityAt: fresh } }, stranded],
  ['leased', { r: { lease_token: 'held' } }, ['main-stranded']],
  ['retry-lease-targets-json-null', { r: { retryNotBefore: null, lease_token: null },
    x: { instanceNodeId: null, connectorIdHint: null, catalogUserSession: null } }, 'all'],
  ['lease-string-null', { r: { lease_token: 'null' } }, ['main-stranded']],
  ['node', { x: { instanceNodeId: 'node' } }, stranded],
  ['connector', { x: { connectorIdHint: 'connector' } }, stranded],
  ['catalog', { x: { catalogUserSession: true } }, stranded],
  ['catalog-string-false', { x: { catalogUserSession: 'false' } }, 'all'],
  ['catalog-bool-false', { x: { catalogUserSession: false } }, 'all'],
  ['count-JSON-null', { r: { respawnCount: null } }, 'all'],
  ['count-string', { r: { respawnCount: '99' } }, 'all'],
  ['count-missing', { r: { respawnCount: undefined } }, stranded],
  ['spent-count', { r: { respawnCount: 5 } }, stranded],
  ['gear-string-not-json-bool', { d: { gear_independent_turn: 'true' } }, stranded],
  ['non-direct', { x: { executionMode: 'managed' } }, stranded],
  ['non-gear', { x: { agentType: 'assistant' } }, stranded],
  ['text-true-inflight', { r: { inFlight: 'true' } }, 'all'],
  ['context-at-cap/turn', { r: { inFlight: false, respawnCount: 9, settledRecovery: 'context', inFlightKind: 'turn' } }, branch],
  ['context-at-cap/not-turn', { r: { inFlight: false, respawnCount: 9, settledRecovery: 'context' } }, ['branch-stranded']],
  ['spent/evidence', { r: { inFlight: false, respawnCount: 9, settledRecovery: 'evidence_only' } }, branch],
  ['spent/pending-string', { r: { inFlight: false, respawnCount: 9, settledTurnPending: 'true' } }, ['branch-gear']],
  ['missing-revision', { r: { revision: undefined } }, 'all'],
  ['null-inflight', { r: { inFlight: null } }, gear],
  ['null-activity', { r: { lastActivityAt: null } }, stranded],
  ['resolved', { d: { status: 'completed' } }, 'none'],
  ['wrong-class', { type: 'agent_action' }, 'none'],
  ['untrusted', { trusted: false }, 'none'],
  ['sql-null-details', { noDetails: true }, 'none'],
]

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const exampleRows = cases.map(([, example, membership], i) => {
  const details = { status: 'running', gear_independent_turn: true, ...example.d,
    assistant_recovery: { respawnCount: 0, lastActivityAt: stale, revision: `revision-${i}`, inFlight: true,
      execution: { agentType: 'gear', executionMode: 'direct', ...example.x }, ...example.r } }
  const id = uuid(i + 1)
  const created = example.created || new Date(Date.parse(stale) - 1000 * (i + 1)).toISOString()
  return { id, membership, values: `('${id}', '${id}', '${uuid(100)}', '${uuid(101)}',
    '${example.type || 'user_action'}', ${example.trusted ?? true}, '${created}',
    ${example.noDetails ? 'NULL' : `'${JSON.stringify(details)}'`})` }
})

export const expectedIds = (shape: Shape) => exampleRows.filter(({ membership }) =>
  membership === 'all' || (Array.isArray(membership) && membership.includes(shape))).map(row => row.id).sort()

export const schema = `CREATE TABLE public.instance_logs (
  id uuid PRIMARY KEY, instance_id uuid NOT NULL, site_id uuid NOT NULL, user_id uuid,
  log_type text NOT NULL, trusted_user_action boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL,
  details jsonb, message text NOT NULL DEFAULT repeat('m',650));
  ALTER TABLE public.instance_logs ENABLE ROW LEVEL SECURITY;
  GRANT SELECT ON public.instance_logs TO service_role;`

// Roughly the 589k-row / 477 MiB catalog footprint: ~0.48% user_action,
// ~0.047% trusted; skew the other types too (generic planner sees n_distinct).
// Spread events over pages/time instead of clustering checkpoint rows together.
// Out-of-line, incompressible 5 KiB JSON on bulk actions measures detoasting
// at selection time; the DDL doesn't store the checkpoint itself.
export const bulkRows = `WITH payload AS (SELECT string_agg(md5(i::text),'' ORDER BY i) AS s FROM generate_series(1,160) i)
  INSERT INTO instance_logs (id, instance_id, site_id, user_id, log_type,
  trusted_user_action, created_at, details)
  SELECT gen_random_uuid(), md5((i % 997)::text)::uuid, '${uuid(100)}', '${uuid(101)}',
    CASE WHEN i % 208 = 0 THEN 'user_action' WHEN i % 100 < 28 THEN 'tool_call'
      WHEN i % 100 < 55 THEN 'thinking' WHEN i % 100 < 79 THEN 'agent_action'
      ELSE (ARRAY['tool_result','error','performance','infrastructure','system','system_action',
        'workflow_execution','step_execution','execution_summary','session_acquired','user_attention_required',
        'session_request','user_message'])[1 + i % 13] END, i % 2496 = 0,
    timestamptz '2026-12-15 12:00Z' - i * interval '5 seconds',
    CASE WHEN i % 208 = 0 THEN '{"status":"completed","assistant_recovery":{"inFlight":true}}'::jsonb
      || jsonb_build_object('body',payload.s) ELSE '{}' END
    FROM generate_series(1,600000) i CROSS JOIN payload;`

export const edgeRows = `INSERT INTO instance_logs (id,instance_id,site_id,user_id,log_type,
  trusted_user_action,created_at,details) VALUES ${exampleRows.map(e => e.values).join(',\n')};`

export const baselineIndexes = [
  'idx_instance_logs_created_at ON instance_logs (created_at)',
  'idx_instance_logs_log_type ON instance_logs (log_type)',
  'idx_instance_logs_lookup ON instance_logs (instance_id,log_type,created_at DESC)',
  `idx_instance_logs_trusted_user_action ON instance_logs (instance_id,created_at DESC,id DESC)
    WHERE log_type = 'user_action' AND trusted_user_action = true`,
  `instance_logs_user_action_requirement_created_idx ON instance_logs (instance_id,(details->>'requirement_id'),created_at DESC,id DESC)
    WHERE log_type = 'user_action'`,
]

// 225 straddling the 200/100 caps. Strand order has NO id tie-break in the
// route: the only timestamp tie is safely inside its selected set. The Gear
// tie is exactly across the 100th row; insert in reverse id order.
export const cappedRows = `WITH eligible AS (SELECT details FROM instance_logs WHERE id='${uuid(1)}')
  INSERT INTO instance_logs (id,instance_id,site_id,user_id,log_type,trusted_user_action,created_at,details)
  SELECT ('00000000-0000-4000-8000-' || lpad((i+1000)::text,12,'0'))::uuid,
    ('00000000-0000-4000-8000-' || lpad((i+1000)::text,12,'0'))::uuid,
    '${uuid(100)}','${uuid(101)}','user_action',true,
    timestamptz '2026-12-15T00:00Z' + (CASE WHEN i=101 THEN 100 ELSE i END) * interval '1 second',details
    FROM generate_series(225,1,-1) i CROSS JOIN eligible;
  UPDATE instance_logs SET details=jsonb_set(details,'{status}','"completed"')
    WHERE id BETWEEN '${uuid(1)}' AND '${uuid(99)}' AND details IS NOT NULL;`