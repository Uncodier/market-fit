// SQL counterparts of API/src/app/api/cron/assistant-respawn/{route,independent-gear}.ts:
// perf/operational-db-queries @ d7c898da and main @ fbe161af. Only the two
// recovery candidate reads, NOT the recent-log read or downstream claim.
export const shapes = ['branch-stranded', 'branch-gear', 'main-stranded', 'main-gear'] as const
export type Shape = typeof shapes[number]

// Frozen Date.now() = 2026-12-15T12:00:00Z. PostgREST compares JSON time
// strings as text, but compares created_at as timestamptz. Do not coerce them.
export const day = '2026-12-14T12:00:00.000Z'
export const stale = '2026-12-15T11:45:00.000Z'

export function preparedScan(shape: Shape) {
  const branch = shape.startsWith('branch')
  const gear = shape.endsWith('gear')
  const args: string[] = []
  const bind = (value: string | number | boolean) => {
    // Separate parameters for EACH occurrence, even repeated field names. As in
    // PostgREST's pgFmtJsonPath, pgFmtFilter and limitOffsetF (SqlFragment.hs).
    args.push(`'${value}'`)
    return `$${args.length}`
  }
  const rec = (field: string, json = false) =>
    `details->${bind('assistant_recovery')}${json ? '->' : '->>'}${bind(field)}`
  const execution = (field: string) =>
    `details->${bind('assistant_recovery')}->${bind('execution')}->>${bind(field)}`

  let columns = 'instance_id'
  if (gear) {
    columns = `id,instance_id,site_id,user_id,${rec('revision')} AS revision`
    if (branch) columns += `,${rec('settledRecovery')} AS settled,
      ${rec('settledTurnPending', true)} AS pending,${rec('inFlight', true)} AS in_flight`
  }

  const where = [`log_type = ${bind('user_action')}`, `trusted_user_action = ${bind(true)}`,
    `details->>${bind('status')} = ${bind('running')}`]
  if (gear) {
    where.push(`details->${bind('gear_independent_turn')} = ${bind(true)}`,
      `${execution('agentType')} = ${bind('gear')}`, `${execution('executionMode')} = ${bind('direct')}`)
    const tries = `${rec('respawnCount', true)} < ${bind(5)}`
    where.push(branch ? `(${tries} OR ${rec('settledRecovery')} = ${bind('evidence_only')}
      OR ${rec('settledTurnPending')} = ${bind(true)} OR
      (${rec('settledRecovery')} = ${bind('context')} AND ${rec('inFlightKind')} = ${bind('turn')}))` : tries,
      `${rec('lease_token')} IS NULL`, `${execution('instanceNodeId')} IS NULL`,
      `${execution('connectorIdHint')} IS NULL`,
      `(${execution('catalogUserSession')} IS NULL OR ${execution('catalogUserSession')} = ${bind(false)})`,
      `${rec('lastActivityAt')} <= ${bind(stale)}`)
  } else if (!branch) {
    where.push(`${rec('inFlight')} = ${bind(true)}`)
  } else {
    where.push(`${rec('lease_token')} IS NULL`, `(${rec('inFlight')} = ${bind(true)}
      OR ${rec('settledRecovery')} = ANY(${bind('{context,evidence_only}')}))`)
  }
  if (branch) {
    where.push(`(${rec('retryNotBefore')} IS NULL OR ${rec('retryNotBefore')} <= ${bind(stale)})`,
      `(created_at >= ${bind(day)} OR ${rec('retryNotBefore')} >= ${bind(day)} OR ${rec('lastActivityAt')} >= ${bind(day)})`)
  } else {
    where.push(`created_at >= ${bind(day)}`)
  }
  const select = `SELECT ${columns} FROM public.instance_logs WHERE ${where.join('\n AND ')}
    ORDER BY ${gear ? 'created_at ASC, id ASC' : 'created_at DESC'} LIMIT ${bind(gear ? 100 : 200)} OFFSET ${bind(0)}`
  return { prepare: `PREPARE candidate AS ${select};`, execute: `EXECUTE candidate(${args.join(',')});` }
}