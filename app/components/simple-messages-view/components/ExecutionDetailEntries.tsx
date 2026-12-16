import { Fragment, type ReactNode } from 'react'
import { useRobotDashboardScope } from '@/app/context/robot-dashboard-scope'
import { Button } from '@/app/components/ui/button'
import { Skeleton } from '@/app/components/ui/skeleton'
import { getProcessActivity, type ProcessGroupEntry } from '../group-timeline-process'
import { getToolCallMeta } from '../parse-tool-call'
import type { InstanceLog } from '../types'
import { hasReadableDetailId, useExecutionDetails } from '../hooks/use-execution-details'

type Props = {
  entries: ProcessGroupEntry[]
  selectedInstanceId?: string
  renderEntry: (entry: ProcessGroupEntry, hydrated?: boolean) => ReactNode
}

function PrivateReceipt({ log }: { log: InstanceLog }) {
  const details = log.details
  const outcome = ['passed', 'failed', 'unknown'].includes(details?.operation_outcome) ? details.operation_outcome
    : details?.tool_failed === true || details?.tool_success === false ? 'failed'
    : details?.tool_success === true ? 'passed' : details?.status === 'pending' ? 'pending' : null
  return <p className="text-xs text-muted-foreground">{getProcessActivity(log).label}{outcome && ` · ${outcome}`}</p>
}

function ScopedEntries({ entries, siteId, instanceId, renderEntry }: Omit<Props, 'selectedInstanceId'> & { siteId: string; instanceId: string }) {
  const inScope = (log: InstanceLog) => log.site_id === siteId && log.instance_id === instanceId && hasReadableDetailId(log.id, siteId)
  const rows = entries.flatMap(entry => entry.type === 'log' && entry.data.details_deferred && inScope(entry.data)
    && !getToolCallMeta(entry.data).privateArguments ? [entry.data] : [])
  const { loaded, denied, loading, failed, hasMore, loadMore, retry } = useExecutionDetails(rows, siteId, instanceId)
  if (denied) return <p role="alert" className="text-xs text-muted-foreground">You do not have access to these execution details.</p>

  return <>
    {entries.map(entry => {
      const key = `${entry.type}-${entry.data.id}`
      if (entry.type !== 'log' || !entry.data.details_deferred) return <Fragment key={key}>{renderEntry(entry)}</Fragment>
      const base = entry.data
      if (!inScope(base) || loaded.get(base) === null) return <p key={key} className="text-xs text-muted-foreground">Execution details unavailable.</p>
      if (getToolCallMeta(base).privateArguments) return <PrivateReceipt key={key} log={base} />
      const detail = loaded.get(base)
      if (!detail) return <p key={key} className="text-xs text-muted-foreground">{getProcessActivity(base).label}</p>
      // Keep the projected timeline's canonical log type, identity, time and position;
      // restore the original tool name and complete fields only in this open row.
      const log: InstanceLog = { ...base, message: detail.message, tool_name: detail.tool_name || base.tool_name,
        tool_args: detail.tool_args, tool_result: detail.tool_result, screenshot_base64: detail.screenshot_base64,
        details: detail.details, details_deferred: false }
      if (getToolCallMeta(log).privateArguments) return <PrivateReceipt key={key} log={log} />
      return <Fragment key={key}>{renderEntry({ ...entry, data: log }, true)}</Fragment>
    })}
    {loading && <div role="status" className="space-y-2 py-2">
      <span className="sr-only">Loading execution details…</span>
      <Skeleton aria-hidden="true" className="h-4 w-40 motion-reduce:animate-none" />
      <Skeleton aria-hidden="true" className="h-10 w-full motion-reduce:animate-none" />
    </div>}
    {failed && <div className="flex items-center gap-2">
      <p role="alert" className="text-xs text-muted-foreground">Could not load execution details.</p>
      <Button type="button" variant="outline" size="sm" onClick={retry}>Retry loading details</Button>
    </div>}
    {hasMore && !loading && !failed && <Button type="button" variant="outline" size="sm" onClick={loadMore}>Load more execution details</Button>}
  </>
}

export function ExecutionDetailEntries({ entries, selectedInstanceId, renderEntry }: Props) {
  const scope = useRobotDashboardScope()
  if (!entries.some(entry => entry.type === 'log' && entry.data.details_deferred)) {
    return <>{entries.map(entry => <Fragment key={`${entry.type}-${entry.data.id}`}>{renderEntry(entry)}</Fragment>)}</>
  }
  if (!scope || !scope.actorId || !selectedInstanceId) return <p role="status" className="text-xs text-muted-foreground">Execution details unavailable.</p>
  return <ScopedEntries key={JSON.stringify([scope.actorId, scope.siteId, scope.revision, selectedInstanceId])}
    entries={entries} siteId={scope.siteId} instanceId={selectedInstanceId} renderEntry={renderEntry} />
}