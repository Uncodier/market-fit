import type { InstanceLog } from '@/app/components/simple-messages-view/types'
import { groupTimelineProcess } from '@/app/components/simple-messages-view/group-timeline-process'
import { MessageItem } from '@/app/components/simple-messages-view/components/MessageItem'
import { UserWorkflowMeta } from '@/app/components/simple-messages-view/components/UserWorkflowMeta'
import { render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { ProcessGroupItem } from "@/app/components/simple-messages-view/components/ProcessGroupItem"
import { AuthContext, type AuthContextValue } from '@/app/components/auth/auth-context'

jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
jest.mock("remark-gfm", () => ({ __esModule: true, default: jest.fn() }))
jest.mock("remark-breaks", () => ({ __esModule: true, default: jest.fn() }))
jest.mock("@/app/context/SiteContext", () => ({
  useSite: () => ({ currentSite: { id: "site-1" } }),
}))
jest.mock("@/app/components/ui/use-toast", () => ({
  useToast: () => ({ toast: jest.fn() }),
}))
jest.mock("@/app/records/response-record-actions", () => ({
  syncAiFeedbackRecord: jest.fn(),
  createResponseRecord: jest.fn(),
  getResponseRecordCategories: jest.fn().mockResolvedValue({ categories: [] }),
}))
jest.mock("@/app/components/simple-messages-view/components/InstanceNodeChildren", () => ({
  InstanceNodeChildren: ({ leading }: { leading: ReactNode }) => (
    <div>
      {leading}
      <button type="button">Branch to Node</button>
    </div>
  ),
}))

jest.mock('@/app/components/simple-messages-view/hooks/useUserProfile', () => ({ useUserProfile: () => ({ userProfile: null }) }))

describe("ProcessGroupItem", () => {
  it('shows one non-interactive requirement line even if the old accordion was open', () => {
    const onToggleExpand = jest.fn()
    const entries = Array.from({ length: 20 }, (_, index) => {
      const timestamp = new Date(1700000000000 + (index === 19 ? 37000 : index * 1000)).toISOString()
      return { type: 'log', timestamp, data: { id: `row-${index}`, created_at: timestamp, log_type: 'tool_call',
        level: 'info', message: 'Not a conversation reply', details_deferred: true, details: {
          execution_mode: 'requirement', requirement_id: 'audit', session_id: 'session', execution_generation: 7,
          run_id: 'cycle', tool_call_id: `call-${index}`,
        } } }
    })
    const groups = groupTimelineProcess(entries)
    expect(groups).toHaveLength(1)
    const props = { group: groups[0].data, isDarkMode: false, isExpanded: true, onToggleExpand,
      collapsedToolDetails: new Set<string>(), onToggleToolDetails: jest.fn() }
    const { container, rerender } = render(<ProcessGroupItem {...props} isLive />)
    expect(screen.getByText('Working · 20 steps · 37s')).toBeVisible()
    expect(screen.getByText('▸')).toHaveAttribute('aria-hidden', 'true')
    expect(container.querySelector('button, [aria-expanded], [aria-controls]')).toBeNull()
    expect(screen.queryByText('Not a conversation reply')).toBeNull()
    rerender(<ProcessGroupItem {...props} isLive={false} />)
    expect(screen.getByText('Worked · 20 steps · 37s')).toBeVisible()
    expect(onToggleExpand).not.toHaveBeenCalled()
  })

  it("moves the live activity below the response once text is available", () => {
    render(
      <ProcessGroupItem
        group={{
          groupId: "process-streaming",
          entries: [
            {
              type: "log",
              timestamp: "2026-09-15T12:00:00.000Z",
              data: {
                id: "thinking-1",
                instance_id: "instance-1",
                log_type: "thinking",
                level: "info",
                message: "",
                created_at: "2026-09-15T12:00:00.000Z",
              },
            },
            {
              type: "log",
              timestamp: "2026-09-15T12:00:01.000Z",
              data: {
                id: "answer-stream",
                instance_id: "instance-1",
                log_type: "agent_action",
                level: "info",
                message: "The response has started streaming.",
                created_at: "2026-09-15T12:00:01.000Z",
              },
            },
          ],
        }}
        isDarkMode={false}
        isExpanded={false}
        isLive
        onToggleExpand={jest.fn()}
        collapsedToolDetails={new Set()}
        onToggleToolDetails={jest.fn()}
      />,
    )

    const response = screen
      .getAllByText("The response has started streaming.")
      .find((element) => element.tagName === "DIV")
    const activity = screen.getByRole("button", { name: /The response has started streaming/i })

    expect(response).toBeDefined()
    expect(response!.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("shows the response toolbar on the final workflow answer", () => {
    render(
      <ProcessGroupItem
        group={{
          groupId: "process-1",
          userPrompt: "What should I do next?",
          entries: [
            {
              type: "log",
              timestamp: "2026-09-15T12:00:00.000Z",
              data: {
                id: "answer-1",
                instance_id: "instance-1",
                log_type: "agent_action",
                level: "info",
                message: "Here is the final answer.",
                created_at: "2026-09-15T12:00:00.000Z",
              },
            },
          ],
        }}
        isDarkMode={false}
        isExpanded={false}
        onToggleExpand={jest.fn()}
        collapsedToolDetails={new Set()}
        onToggleToolDetails={jest.fn()}
      />,
    )

    expect(screen.getByRole("toolbar", { name: "Copy and rate this response" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Good response" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Save as record" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Branch to Node" })).toBeInTheDocument()
  })

  it('renders the private final receipt inline without the shared copy, feedback, record or branch actions', () => {
    const id = '00000000-0000-4000-8000-000000000001'
    const auth = { user: { id, is_anonymous: false }, isLoading: false } as AuthContextValue
    render(<AuthContext.Provider value={auth}><ProcessGroupItem group={{ groupId: 'group', entries: [{
      type: 'log', timestamp: '', data: { id: 'response', instance_id: 'instance', created_at: '', level: 'info',
        log_type: 'agent_action', user_id: id, parent_log_id: id, details: { response_type: 'assistant_response', user_log_id: id, total_tool_calls: 2 },
        message: `This answer uses private connector data. [Open your answer](/robots/private-answer/${id}).` },
    }] }} isDarkMode={false} isExpanded={false} onToggleExpand={jest.fn()} collapsedToolDetails={new Set()} onToggleToolDetails={jest.fn()} /></AuthContext.Provider>)
    expect(screen.getByTitle('Private Ask answer')).toHaveAttribute('src', `/robots/private-answer/${id}/inline`)
    expect(screen.queryByRole('toolbar')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Branch to Node' })).toBeNull()
  })
})


it('renders the persisted interruption once on reload, without a retry, a live spinner or answer actions', () => {
  const action: InstanceLog = { id: 'user-action', instance_id: 'instance', site_id: 'site', user_id: 'user', log_type: 'user_action',
    level: 'info', message: 'Original request', created_at: '2026-12-01T12:00:00Z',
    details: { request_id: 'request', status: 'paused', prompt_source: 'assistant_route' } }
  const note: InstanceLog = { ...action, id: 'notice', log_type: 'agent_action', parent_log_id: action.id,
    created_at: '2026-12-01T12:00:30Z', message: 'This turn paused because the model provider could not process the request.',
    details: { code: 'ASSISTANT_INTERRUPTED_PAUSED', response_type: 'assistant_response', source: 'assistant_recovery_pause',
      user_log_id: action.id, request_id: 'request' } }
  const timeline = groupTimelineProcess([action, note].map(data => ({ type: 'log', timestamp: data.created_at, data })))
  expect(timeline.map(item => item.type)).toEqual(['log', 'log'])
  render(<><UserWorkflowMeta log={action} onCancel={jest.fn()} /><MessageItem log={timeline[1].data} isDarkMode={false} /></>)
  expect(screen.getByRole('status')).toHaveTextContent(note.message)
  expect(screen.queryByText('Status')).toBeNull()
  expect(screen.getByText('Paused')).toBeInTheDocument()
  expect(screen.getAllByText(note.message)).toHaveLength(1)
  expect(screen.queryByRole('toolbar')).toBeNull()
  expect(screen.queryByText(/try again|thinking|running|retry/i)).toBeNull()
})


it('keeps operational errors visible without a generic card title or answer actions', () => {
  render(<MessageItem isDarkMode={false} log={{ id: 'error', created_at: '', log_type: 'error', level: 'error', message: 'Audio unavailable' }} />)
  expect(screen.getByRole('alert')).toHaveTextContent('Audio unavailable')
  expect(screen.queryByText('Error')).toBeNull()
  expect(screen.queryByRole('toolbar')).toBeNull()
})

it('displays the requirement conclusion separately without replacing the chat answer or hiding delivery status', () => {
  const base: InstanceLog = { id: 'chat', instance_id: 'instance', created_at: '', log_type: 'agent_action', level: 'info', message: 'Chat answer' }
  const items = [base, { ...base, id: 'done', message: 'Requirement conclusion',
    details: { execution_mode: 'requirement', response_type: 'assistant_response', source: 'finish_task' } },
    { ...base, id: 'delivery', message: 'A file was delivered', details: { execution_mode: 'requirement', event_key: 'cloud-delivery:run' } }]
  const timeline = groupTimelineProcess(items.map(data => ({ type: 'log', timestamp: data.created_at, data })))
  render(<>{timeline.map(item => item.type === 'log' ? <MessageItem key={item.data.id} log={item.data} isDarkMode={false} /> :
    <ProcessGroupItem key={item.data.groupId} group={item.data} isExpanded={false} isDarkMode={false} onToggleExpand={jest.fn()}
      collapsedToolDetails={new Set()} onToggleToolDetails={jest.fn()} />)}</>)
  expect(screen.getByText('Chat answer')).toBeVisible()
  expect(screen.getByText('Requirement result').parentElement).toHaveTextContent('Requirement conclusion')
  expect(screen.getByRole('status')).toHaveTextContent('A file was delivered')
  expect(screen.getAllByRole('toolbar')).toHaveLength(2)
})
