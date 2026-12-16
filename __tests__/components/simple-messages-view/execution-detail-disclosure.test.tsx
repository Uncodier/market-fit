import { StrictMode, useState, type ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { RobotDashboardScopeContext } from '@/app/context/robot-dashboard-scope'
import { createClient } from '@/lib/supabase/client'
import { ProcessGroupItem } from '@/app/components/simple-messages-view/components/ProcessGroupItem'
import { StandaloneExecutionItem } from '@/app/components/simple-messages-view/components/StandaloneExecutionItem'
import { EXECUTION_DETAIL_PAGE_SIZE } from '@/app/components/simple-messages-view/hooks/use-execution-details'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'

jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
jest.mock('react-markdown', () => ({ __esModule: true, default: ({ children }: { children: ReactNode }) => children }))
jest.mock('remark-breaks', () => ({ __esModule: true, default: jest.fn() }))
jest.mock('remark-gfm', () => ({ __esModule: true, default: jest.fn() }))
jest.mock('@/app/components/simple-messages-view/components/InstanceNodeChildren', () => ({ InstanceNodeChildren: () => null }))
jest.mock('@/app/components/simple-messages-view/components/InstanceLogCopyFeedbackBar', () => ({
  InstanceLogCopyFeedbackBar: ({ textToCopy }: { textToCopy: string }) => <button title={textToCopy}>Copy response</button>,
}))
jest.mock('@/app/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }))

const scope = { siteId: 'detail-site', actorId: 'member', revision: 1 }
const instanceId = 'detail-robot'
const log = (i: number, extra: Partial<InstanceLog> = {}): InstanceLog => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, instance_id: instanceId, site_id: scope.siteId,
  created_at: '2026-12-15T00:00:00Z', log_type: 'tool_call', level: 'info', tool_name: 'web_search',
  details_deferred: true, message: '', ...extra,
})
const answer = log(999, { log_type: 'agent_action', details_deferred: false, tool_name: undefined, message: 'Saved answer' })

type Result = { data?: InstanceLog[]; status?: number; error?: { code: string } }
function database() {
  const reads: { table: string; fields: string; filters: [string, string][]; ids: string[]; limit: number;
    signal: AbortSignal; finish: (result: Result) => void }[] = []
  jest.mocked(createClient).mockReturnValue({ from: (table: string) => {
    let fields: string, ids: string[], limit: number, signal: AbortSignal
    const filters: [string, string][] = []
    const query = { select: (v: string) => { fields = v; return query }, eq: (c: string, v: string) => { filters.push([c, v]); return query },
      in: (c: string, v: string[]) => { expect(c).toBe('id'); ids = v; return query }, limit: (v: number) => { limit = v; return query },
      abortSignal: (v: AbortSignal) => { signal = v; return query }, retry: (v: boolean) => { expect(v).toBe(false); return query },
      then: (finish: (result: Result) => void) => reads.push({ table, fields, filters, ids, limit, signal, finish }) }
    return query
  } } as unknown as ReturnType<typeof createClient>)
  return reads
}

function Group({ rows, selected = instanceId, name = 'group' }: { rows: InstanceLog[]; selected?: string; name?: string }) {
  const [expanded, setExpanded] = useState(false)
  return <ProcessGroupItem group={{ groupId: name, entries: rows.map(data => ({ type: 'log', timestamp: data.created_at, data })) }}
    selectedInstanceId={selected} isDarkMode={false} isExpanded={expanded} onToggleExpand={() => setExpanded(value => !value)}
    collapsedToolDetails={new Set(rows.map(row => row.id))} onToggleToolDetails={jest.fn()} />
}
function withinScope(children: ReactNode, access: typeof scope | null = scope) {
  return <StrictMode><RobotDashboardScopeContext.Provider value={access}>{children}</RobotDashboardScopeContext.Provider></StrictMode>
}
const detail = (base: InstanceLog, output: string) => ({ ...base, message: '', details: { hydrated: true }, tool_result: { output } })
const click = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }))

it('keeps answers visible with zero detail reads until expansion, then restores only the chosen group in timeline order', async () => {
  const reads = database(), first = log(1), second = log(2), other = log(3)
  const elements = (props = {}) => withinScope(<><Group rows={[first, second, answer]} {...props} /><Group rows={[other]} name="other" /></>)
  const view = render(elements())
  expect(screen.getByText('Saved answer')).toBeVisible()
  const toggle = screen.getByRole('button', { name: /^2 steps/ })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(document.getElementById(toggle.getAttribute('aria-controls')!)).not.toBeVisible()
  expect(reads).toHaveLength(0)
  fireEvent.click(toggle)
  await waitFor(() => expect(reads).toHaveLength(1))
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('status')).toHaveTextContent('Loading execution details')
  expect(screen.getByRole('status').querySelector('.animate-pulse')).not.toBeNull()
  expect(reads[0]).toMatchObject({ table: 'instance_log_execution_details', fields: expect.stringContaining('tool_result'),
    filters: [['site_id', scope.siteId], ['instance_id', instanceId]], ids: [first.id, second.id], limit: 2 })
  await act(async () => reads[0].finish({ data: [detail(second, 'Second output'), detail(other, 'Wrong group'), detail(first, 'First output')] }))
  const a = screen.getByText('"First output"'), b = screen.getByText('"Second output"')
  expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.queryByText('"Wrong group"')).toBeNull()
  expect(screen.queryByRole('status')).toBeNull()
  expect(first).not.toHaveProperty('tool_result')
  view.rerender(elements())
  const tool = screen.getAllByRole('button', { name: /Tool call: Web Search/ })[0]
  expect(tool).toHaveAttribute('aria-expanded', 'true')
  fireEvent.click(tool)
  expect(tool).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText('"First output"')).toBeNull()
  fireEvent.click(tool)
  expect(screen.getByText('"First output"')).toBeVisible()
  expect(reads).toHaveLength(1)
  fireEvent.click(toggle)
  expect(screen.getByText('Saved answer')).toBeVisible()
  expect(screen.queryByText('"Second output"')).toBeNull()
})

it('reads a bounded page per click and retries only the failed page while retaining completed rows', async () => {
  const reads = database(), rows = Array.from({ length: EXECUTION_DETAIL_PAGE_SIZE + 1 }, (_, i) => log(i + 1))
  render(withinScope(<Group rows={rows} />))
  click(/steps/)
  await waitFor(() => expect(reads).toHaveLength(1))
  const page = rows.slice(0, EXECUTION_DETAIL_PAGE_SIZE), last = rows.at(-1)!
  expect(reads[0].ids).toEqual(page.map(row => row.id))
  await act(async () => reads[0].finish({ data: page.map((row, i) => detail(row, `output ${i}`)) }))
  expect(reads).toHaveLength(1)
  click('Load more execution details')
  await waitFor(() => expect(reads).toHaveLength(2))
  expect(reads[1].ids).toEqual([last.id])
  await act(async () => reads[1].finish({ status: 503, error: { code: 'unavailable' } }))
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load execution details')
  expect(screen.getByText('"output 0"')).toBeVisible()
  click('Retry loading details')
  await waitFor(() => expect(reads).toHaveLength(3))
  expect(reads[2].ids).toEqual([last.id])
  await act(async () => reads[2].finish({ data: [detail(last, 'Last output')] }))
  expect(screen.getByText('"Last output"')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Load more execution details' })).toBeNull()
})

it('aborts on collapse and refuses late or mismatched rows, including after a scope revision', async () => {
  const reads = database(), row = log(1), wrongBase = log(2, { instance_id: 'other' })
  const elements = (access: typeof scope | null) => withinScope(<Group rows={[row, wrongBase, answer]} />, access)
  const view = render(elements(scope))
  click(/2 steps/)
  await waitFor(() => expect(reads).toHaveLength(1))
  expect(reads[0].ids).toEqual([row.id])
  click(/2 steps/)
  expect(reads[0].signal.aborted).toBe(true)
  click(/2 steps/)
  await waitFor(() => expect(reads).toHaveLength(2))
  await act(async () => reads[0].finish({ data: [detail(row, 'Late output')] }))
  expect(screen.queryByText('"Late output"')).toBeNull()
  await act(async () => reads[1].finish({ data: [{ ...detail(row, 'Other site'), site_id: 'outside' }] }))
  expect(screen.queryByText('"Other site"')).toBeNull()
  expect(screen.getAllByText('Execution details unavailable.')).toHaveLength(2)
  view.rerender(elements({ ...scope, revision: 2 }))
  await waitFor(() => expect(reads).toHaveLength(3))
  await act(async () => reads[2].finish({ data: [detail(row, 'Current output')] }))
  expect(screen.getByText('"Current output"')).toBeVisible()
  view.rerender(elements(null))
  expect(screen.queryByText('"Current output"')).toBeNull()
  expect(screen.getByText('Saved answer')).toBeVisible()
  expect(reads).toHaveLength(3)
})

it('reloads a changed execution while open and clears all previously loaded details on a denial', async () => {
  const reads = database(), first = log(1), second = log(2)
  const view = render(withinScope(<Group rows={[first, second, answer]} />))
  click(/2 steps/)
  await waitFor(() => expect(reads).toHaveLength(1))
  await act(async () => reads[0].finish({ data: [detail(first, 'First'), detail(second, 'Stale value')] }))
  view.rerender(withinScope(<Group rows={[first, { ...second, details: { status: 'completed' } }, answer]} />))
  expect(screen.queryByText('"Stale value"')).toBeNull()
  expect(screen.getByText('"First"')).toBeVisible()
  await waitFor(() => expect(reads).toHaveLength(2))
  expect(reads[1].ids).toEqual([second.id])
  await act(async () => reads[1].finish({ status: 403, error: { code: '42501' } }))
  expect(screen.getByRole('alert')).toHaveTextContent('You do not have access')
  expect(screen.queryByText('"First"')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Retry loading details' })).toBeNull()
  expect(screen.getByText('Saved answer')).toBeVisible()
})

it('does not hydrate, copy, or offer feedback writes for projected private tools', async () => {
  const reads = database(), label = 'Tool call: Call: Provider connector'
  const row = log(1, { tool_name: 'tools', details: { private_arguments: true, tool_origin: 'provider', action: 'call', operation_outcome: 'unknown' },
    message: 'tools: name=private-canary', tool_result: { output: 'private-canary' } })
  const { container } = render(withinScope(<Group rows={[row]} />))
  click('1 step')
  expect(screen.getByText(`${label} · unknown`)).toBeVisible()
  expect(container.innerHTML).not.toContain('private-canary')
  expect(screen.queryByRole('button', { name: 'Copy response' })).toBeNull()
  await act(async () => {})
  expect(reads).toHaveLength(0)
})

it('loads a standalone artifact only on its own disclosure and restores the artifact renderer', async () => {
  const reads = database(), artifact = log(1, { tool_name: 'show_artifact' })
  render(withinScope(<StandaloneExecutionItem selectedInstanceId={instanceId} log={artifact} isDarkMode={false} />))
  expect(reads).toHaveLength(0)
  click('Artifact details')
  await waitFor(() => expect(reads).toHaveLength(1))
  expect(reads[0].ids).toEqual([artifact.id])
  await act(async () => reads[0].finish({ data: [{ ...artifact, tool_args: { title: 'Open report', thought_process: 'Report is ready.' } }] }))
  expect(screen.getByText('Open report')).toBeVisible()
  expect(screen.getByText('Report is ready.')).toBeVisible()
  click('Artifact details')
  expect(screen.queryByText('Open report')).toBeNull()
})

it('keeps a structured completion in its step card when only the stored arguments carry the event', async () => {
  const reads = database()
  const step = log(1, { log_type: 'tool_result', tool_name: 'structured_output', message: 'event=step_completed step=4' })
  render(withinScope(<Group rows={[step, answer]} />))
  click(/1 step/)
  await waitFor(() => expect(reads).toHaveLength(1))
  await act(async () => reads[0].finish({ data: [{ ...step, log_type: 'system', message: '',
    tool_args: { event: 'step_completed', step: 4, assistant_message: 'Validated checkout' } }] }))
  expect(screen.getByText('Step 4 completed')).toBeVisible()
  expect(screen.getByText('Validated checkout')).toBeVisible()
  expect(screen.getByText('Saved answer')).toBeVisible()
  expect(screen.queryByText('Tool result: Structured Output')).toBeNull()
})

it('accepts local fixture IDs only in the authorized demo site', async () => {
  const reads = database(), demo = { ...scope, siteId: 'demo-saas' }
  const row = log(1, { id: 'log-saas-2', instance_id: 'remote-saas-1' })
  const tree = (access: typeof scope) => withinScope(<Group rows={[{ ...row, site_id: access.siteId }]} selected="remote-saas-1" />, access)
  const view = render(tree(scope))
  click('1 step')
  expect(screen.getByText('Execution details unavailable.')).toBeVisible()
  expect(reads).toHaveLength(0)
  view.rerender(tree(demo))
  await waitFor(() => expect(reads).toHaveLength(1))
  expect(reads[0]).toMatchObject({ filters: [['site_id', demo.siteId], ['instance_id', row.instance_id]], ids: [row.id] })
  await act(async () => reads[0].finish({ data: [{ ...detail(row, 'Demo result'), site_id: demo.siteId }] }))
  expect(screen.getByText('"Demo result"')).toBeVisible()
})

it('offers a bounded retry on timeout and ignores the first request if it returns late', async () => {
  jest.useFakeTimers()
  try {
    const reads = database(), row = log(1)
    render(withinScope(<Group rows={[row, answer]} />))
    click(/1 step/)
    await act(async () => { await jest.advanceTimersByTimeAsync(15_000) })
    expect(reads[0].signal.aborted).toBe(true)
    expect(screen.queryByRole('status')).toBeNull()
    click('Retry loading details')
    await act(async () => { await jest.advanceTimersByTimeAsync(0) })
    await act(async () => reads[1].finish({ data: [detail(row, 'Retry result')] }))
    await act(async () => reads[0].finish({ data: [detail(row, 'Obsolete result')] }))
    expect(screen.getByText('"Retry result"')).toBeVisible()
    expect(screen.queryByText('"Obsolete result"')).toBeNull()
    expect(screen.getByText('Saved answer')).toBeVisible()
  } finally { jest.useRealTimers() }
})