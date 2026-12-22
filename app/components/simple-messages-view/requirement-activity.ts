import { isAssistantProse, isRequirementExecution } from './log-provenance'
import type { InstanceLog } from './types'

type Row = { type: string; data: unknown }
type Scope = { requirementId: string; generation?: number; key: string }

function token(value: unknown): string | undefined {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(value) ? value : undefined
}

function generation(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

// Older secondary log writers omitted generation. Resolve it only from an
// unambiguous matching run in this page, never from the latest chat or status.
export function activityScopes(rows: Row[]) {
  const known = new Map<string, number | null>()
  const scopes = new Map<Row, Scope>()
  const workers = []
  for (const row of rows) {
    const log = row.data as InstanceLog
    if (row.type !== 'log' || !isRequirementExecution(log)) continue
    const { session_id, requirement_id, run_id, execution_generation } = log.details
    const requirementId = token(requirement_id)
    const sessionId = token(session_id)
    const base = [log.site_id, log.instance_id, requirementId, sessionId]
    const run = token(run_id) && JSON.stringify([...base, run_id])
    const gen = generation(execution_generation)
    workers.push({ row, log, base, run, gen, requirementId, sessionId })
    if (requirementId && sessionId && run && execution_generation !== undefined) {
      known.set(run, gen === undefined || (known.has(run) && known.get(run) !== gen) ? null : gen)
    }
  }
  for (const { row, log, base, run, gen, requirementId, sessionId } of workers) {
    const resolved = gen ?? (run ? known.get(run) ?? undefined : undefined)
    const key = requirementId && sessionId && resolved !== undefined ? JSON.stringify(['session', ...base, resolved])
      : run && known.get(run) !== null ? `run:${run}` : `log:${log.id}`
    scopes.set(row, { key, requirementId: requirementId ?? '', generation: resolved })
  }
  return scopes
}

export interface RequirementActivity {
  requirementId: string
  generation?: number
  steps: number
  elapsedMs: number
  failed: boolean
}

export function summarizeActivity(logs: InstanceLog[], scope: Scope): RequirementActivity {
  const calls = new Set<string>()
  let steps = 0, elapsedMs = 0, failed = false
  let lastRun: string | undefined, previous = 0
  for (const log of logs) {
    const details = log.details
    const run = token(details.run_id)
    const at = Date.parse(log.created_at)
    // Only observed intervals inside the same worker invocation. No idle
    // time between cron runs, extrapolation from Date.now or double counting.
    if (run && run === lastRun && previous > 0 && at > previous) elapsedMs += at - previous
    previous = at
    lastRun = run
    if (isAssistantProse(log)) continue
    if (details.tool_failed === true || log.level === 'error' || log.level === 'critical') failed = true
    if (log.log_type === 'tool_call' || log.log_type === 'tool_result') {
      const call = token(details.tool_call_id)
      if (call) calls.add(call)
      else if (log.log_type === 'tool_call') steps++
    } else if (log.log_type === 'agent_action') {
      // A model message announcing tools, its dispatch, receipt and secondary
      // audit describe the same operations. Standalone turns count once.
      if (!details.tool_calls?.length && details.response_type !== 'assistant_step') steps++
    } else if (log.log_type !== 'thinking' || !details.tool_call_id) steps++
  }
  return { requirementId: scope.requirementId, generation: scope.generation,
    steps: Math.max(1, steps + calls.size), elapsedMs, failed }
}

export function isCurrentActivity(activity: RequirementActivity, current?: {
  id?: string; status?: string; execution_generation?: number; execution_hold?: unknown
}) {
  return !!activity.requirementId && current?.id === activity.requirementId && !current.execution_hold &&
    current.status === 'in-progress' && activity.generation !== undefined && activity.generation === current.execution_generation
}