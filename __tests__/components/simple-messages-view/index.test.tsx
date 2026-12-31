import React from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { WorkspaceMessagesView as SimpleMessagesView } from '@/app/components/simple-messages-view/workspace-messages'
import { useSimpleMessagesView } from '@/app/components/simple-messages-view/use-simple-messages-view'
import { createMessagesViewModel } from './messages-view-fixture'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'
import { groupTimelineProcess } from '@/app/components/simple-messages-view/group-timeline-process'
import { getWorkspaceToolActions } from '@/app/components/screen-assistant/workspace-tool-actions'
import { commerceFaqs } from '@/app/components/screen-assistant/faq-commerce'

// Exercise the view and real composer, not network-backed orchestration or ESM markdown parsing.
jest.mock('@/app/components/simple-messages-view/use-simple-messages-view', () => ({ useSimpleMessagesView: jest.fn() }))
jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
jest.mock('remark-gfm', () => ({ __esModule: true, default: jest.fn() }))
jest.mock('remark-breaks', () => ({ __esModule: true, default: jest.fn() }))
jest.mock('@/app/records/response-record-actions', () => ({
  syncAiFeedbackRecord: jest.fn(), createResponseRecord: jest.fn(),
  getResponseRecordCategories: jest.fn().mockResolvedValue({ categories: [] }),
}))
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: 'site' } }) }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock('@/app/components/simple-messages-view/hooks/useAttachmentUpload', () => ({
  useAttachmentUpload: () => ({ uploadFile: jest.fn(), isUploading: false }),
}))
jest.mock('@/app/components/simple-messages-view/hooks/useRequirementStatus', () => ({ useRequirementStatus: () => ({ requirementStatuses: [] }) }))
jest.mock('@/app/components/simple-messages-view/components/ActivitySelector', () => ({ ActivitySelector: () => null }))
jest.mock('@/app/components/simple-messages-view/components/SkillSelector', () => ({ SkillSelector: () => null }))
jest.mock('@/app/components/simple-messages-view/components/MediaParametersToolbar', () => ({ MediaParametersToolbar: () => null }))
jest.mock('@/app/components/simple-messages-view/components/InstanceContextUsage', () => ({ InstanceContextUsage: () => null }))
jest.mock('@/app/components/ui/context-selector-modal', () => ({ ContextSelectorModal: () => null }))
jest.mock('@/app/components/context/context-mention-picker', () => ({ ContextMentionPicker: () => null }))
jest.mock('@/app/components/simple-messages-view/components/MessageItem', () => ({
  MessageItem: ({ log }: { log: InstanceLog }) => <p>{log.message}</p>,
}))

describe('SimpleMessagesView', () => {
  let model: ReturnType<typeof createMessagesViewModel>
  const savedReply: InstanceLog = {
    id: 'saved', log_type: 'agent_action', level: 'info', message: 'Saved reply', created_at: '2026-12-01T12:00:00Z',
  }
  const showSavedHistory = () => {
    model.shouldShowNewMakina = false
    model.isEmpty = false
    model.processedTimeline = [{ type: 'log', timestamp: savedReply.created_at, data: savedReply }]
  }

  // Turn notices live in history. The composer has its own dictation live region.
  const history = () => within(model.messagesContainerRef.current!)

  beforeEach(() => {
    jest.clearAllMocks()
    model = createMessagesViewModel()
    jest.mocked(useSimpleMessagesView).mockImplementation(props => ({ ...model, ...props }))
  })

  it('renders an empty conversation with a composer without creating a nested main landmark', () => {
    render(<main><SimpleMessagesView /></main>)
    expect(screen.getAllByRole('main')).toHaveLength(1)
    expect(screen.getByRole('textbox')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })

  it('docks actions by the embedded composer and keeps only the guides link after a turn', () => {
    const actions = getWorkspaceToolActions('leads')
    const { rerender } = render(<SimpleMessagesView assistantPane suggestedActions={actions} guide={commerceFaqs.leads} />)
    const quickStart = () => screen.getByRole('region', { name: 'Quick start' })
    expect(screen.getByRole('textbox').closest('.chat-input-container')).toContainElement(quickStart())
    expect(history().queryByRole('region', { name: 'Quick start' })).toBeNull()
    fireEvent.click(within(quickStart()).getByRole('button', { name: actions[0].label }))
    expect(model.setMessage).toHaveBeenCalledWith(actions[0].prompt)
    expect(model.handleSendMessage).not.toHaveBeenCalled()
    showSavedHistory()
    rerender(<SimpleMessagesView assistantPane suggestedActions={actions} guide={commerceFaqs.leads} />)
    expect(within(quickStart()).queryByRole('button', { name: actions[0].label })).toBeNull()
    expect(within(quickStart()).getByRole('button', { name: 'Show all' })).toBeVisible()
    model.isEmpty = true
    rerender(<SimpleMessagesView suggestedActions={actions} />)
    expect(screen.queryByRole('region', { name: 'Quick start' })).toBeNull()
  })

  it('shows the initial skeleton until an empty history is confirmed', () => {
    model.activeRobotInstance = { id: 'instance', status: 'pending' }
    model.isLoadingLogs = true
    const { container, rerender } = render(<SimpleMessagesView />)
    expect(container.querySelector('.animate-pulse')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    model.isLoadingLogs = false
    rerender(<SimpleMessagesView />)
    expect(screen.getByRole('textbox')).toBeEnabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('replaces the history viewport on a cached instance switch without scrolling or remounting the composer', () => {
    showSavedHistory()
    const { rerender } = render(<SimpleMessagesView activeRobotInstance={{ id: 'first' }} />)
    const previous = model.messagesContainerRef.current!
    expect(within(previous).getByText(savedReply.message)).toBeVisible()
    const composer = screen.getByRole('textbox')

    const next = { ...savedReply, id: 'second-reply', message: 'Other reply' }
    model.processedTimeline = [{ type: 'log', timestamp: next.created_at, data: next }]
    rerender(<SimpleMessagesView activeRobotInstance={{ id: 'second' }} />)
    const current = model.messagesContainerRef.current!
    expect(previous).not.toBeInTheDocument()
    expect(within(current).getByText(next.message)).toBeVisible()
    expect(screen.queryByText(savedReply.message)).toBeNull()
    expect(screen.getByRole('textbox')).toBe(composer)

    rerender(<SimpleMessagesView activeRobotInstance={{ id: 'second', status: 'running' }} />)
    expect(model.messagesContainerRef.current).toBe(current)
    expect(model.handleScroll).not.toHaveBeenCalled()
  })

  it('hides previously visible history and the composer on denial without offering a retry', () => {
    model.activeRobotInstance = { id: 'instance', status: 'completed' }
    showSavedHistory()
    const { rerender } = render(<SimpleMessagesView />)
    expect(history().getByText(savedReply.message)).toBeVisible()

    model.historyFailure = 'denied'
    rerender(<SimpleMessagesView />)
    expect(screen.getByRole('alert')).toHaveTextContent('You do not have access to this conversation.')
    expect(screen.queryByText(savedReply.message)).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry loading conversation' })).not.toBeInTheDocument()
    expect(model.loadInstanceLogs).not.toHaveBeenCalled()
  })

  it.each([
    { failure: 'timeout', assistantPane: false, notice: 'Loading the conversation timed out.' },
    { failure: 'unavailable', assistantPane: true, notice: 'Could not load the conversation history.' },
  ] as const)('retries only the history read after a $failure (Help: $assistantPane)', ({ failure, assistantPane, notice }) => {
    model.activeRobotInstance = { id: 'instance', status: 'pending' }
    model.historyFailure = failure
    model.message = 'Unsent draft'
    const props = { assistantPane, createConnectorInstance: jest.fn() }
    const { container, rerender } = render(<SimpleMessagesView {...props} />)
    expect(screen.getByRole('alert')).toHaveTextContent(notice)
    expect(container.querySelector('.animate-pulse')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(model.loadInstanceLogs).not.toHaveBeenCalled()

    const retry = () => screen.getByRole('button', { name: 'Retry loading conversation' })
    fireEvent.click(retry())
    expect(model.loadInstanceLogs).toHaveBeenCalledTimes(1)
    model.isRetryingHistory = true
    rerender(<SimpleMessagesView {...props} />)
    expect(retry()).toBeDisabled()
    fireEvent.click(retry())
    expect(model.loadInstanceLogs).toHaveBeenCalledTimes(1)

    model.historyFailure = undefined
    model.isRetryingHistory = false
    showSavedHistory()
    rerender(<SimpleMessagesView {...props} />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(history().getByText(savedReply.message)).toBeVisible()
    expect(screen.getByRole('textbox')).toHaveValue('Unsent draft')
    expect(model.handleSendMessage).not.toHaveBeenCalled()
    expect(model.sendNow).not.toHaveBeenCalled()
    expect(props.createConnectorInstance).not.toHaveBeenCalled()
  })

  it('shows a verified connector in the composer without a status banner', () => {
    const id = 'ab1a0a11-0000-4000-8000-000000000001'
    model.connector = { id, name: 'Reporting', toolkit: 'supabase' }
    model.connectorSelection = { ...model.connectorSelection, connector: model.connector, selectedId: id, canSelect: true }
    render(<SimpleMessagesView />)
    fireEvent.click(screen.getByRole('button', { name: 'More options: Reporting' }))
    expect(screen.getByRole('button', { name: 'Select connector: Reporting · 00000001' })).toBeEnabled()
    expect(history().queryByRole('status')).not.toBeInTheDocument()
  })
  it('uses the bottom composer for general Help, with only More options, dictation and Send', () => {
    model.activeRobotInstance = { id: '00000000-0000-4000-8000-000000000001' }
    render(<SimpleMessagesView assistantPane />)
    const input = screen.getByRole('textbox'), toolbar = within(input.closest('form')!)
    expect(input.closest('.chat-input-container')).toHaveClass('absolute', 'bottom-0', 'justify-end')
    expect(toolbar.getAllByRole('button')).toHaveLength(3)
    expect(toolbar.getByRole('button', { name: 'More options' })).toBeEnabled()
    expect(toolbar.getByRole('button', { name: 'Dictate a request' })).toBeEnabled()
    expect(toolbar.getByRole('button', { name: 'Send' })).toBeDisabled()
    fireEvent.change(input, { target: { value: '@Ada' } })
    expect(toolbar.getByRole('button', { name: 'Send' })).toBeEnabled()
  })

  it.each(['waiting', 'unknown', 'paused', 'stopped', 'cancelled'] as const)(
    'leaves the composer available without a status control, banner or spinner when %s', phase => {
      model.turnStatus.phase = phase
      const { container } = render(<SimpleMessagesView />)
      expect(screen.queryByRole('button', { name: 'Check status' })).not.toBeInTheDocument()
      expect(history().queryByRole('status')).not.toBeInTheDocument()
      expect(screen.queryByText('Thinking')).not.toBeInTheDocument()
      expect(container.querySelector('.animate-spin')).not.toBeInTheDocument()
      expect(screen.getByRole('textbox')).toBeEnabled()
    },
  )

  it('shows only normal Thinking for a confirmed running turn and removes it on completion', () => {
    model.turnStatus.phase = 'running'
    const { container, rerender } = render(<SimpleMessagesView />)
    expect(screen.getAllByText('Thinking')).toHaveLength(1)
    expect(container.querySelectorAll('.animate-spin')).toHaveLength(1)
    expect(history().queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Check status' })).not.toBeInTheDocument()

    model.turnStatus.phase = 'completed'
    rerender(<SimpleMessagesView />)
    expect(screen.queryByText('Thinking')).not.toBeInTheDocument()
    expect(container.querySelector('.animate-spin')).not.toBeInTheDocument()
    expect(history().queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Check status' })).not.toBeInTheDocument()
  })

  it.each(['completed', 'paused', 'failed'] as const)('keeps the recovered conversation link independent of its %s status', phase => {
    model.turnStatus.phase = phase
    model.turnStatus.foundInstance = 'recovered-instance'
    render(<SimpleMessagesView />)
    if (phase === 'paused') expect(history().getByRole('status')).toHaveTextContent('The original turn was paused.')
    else expect(history().queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open conversation' }))
      .toHaveAttribute('href', '/robots?instance=recovered-instance')
  })

  it('shows a failed plan’s actual conclusion instead of adding a generic failure banner', () => {
    model.turnStatus.phase = 'failed'
    model.isEmpty = false
    model.shouldShowNewMakina = false
    const action: InstanceLog = { id: 'action', log_type: 'user_action', level: 'info', message: 'Run the report',
      created_at: '2026-12-01T12:00:00Z', details: { request_id: 'request', status: 'failed', prompt_source: 'assistant_route' } }
    const answer: InstanceLog = { ...action, id: 'conclusion', log_type: 'agent_action', message: 'No authorized source was available.',
      created_at: '2026-12-01T12:00:01Z', details: { request_id: 'request', response_type: 'assistant_response' } }
    model.processedTimeline = groupTimelineProcess([action, answer].map(data => ({ type: 'log', timestamp: data.created_at, data })))
    render(<SimpleMessagesView />)
    expect(screen.getAllByText(answer.message)).toHaveLength(1)
    expect(history().queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByText(/your request failed|try again|retry/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Check status' })).not.toBeInTheDocument()
  })

  it('still displays a status message when a connector link is unavailable', () => {
    model.connector = { notice: 'This connector link is unavailable.' }
    render(<SimpleMessagesView />)
    expect(history().getByRole('status')).toHaveTextContent('This connector link is unavailable.')
  })

  it('applies the custom className to the conversation shell', () => {
    const { container } = render(<SimpleMessagesView className="custom-class" />)
    expect(container.firstElementChild).toHaveClass('custom-class', 'flex', 'flex-col')
    expect(container.firstElementChild).toContainElement(screen.getByRole('textbox'))
  })

  it('keeps conversation context inside the scrollable history, not the pinned composer', () => {
    render(<SimpleMessagesView conversationContext={<div role="note">Requirement conversation context</div>} />)
    const card = screen.getByRole('note')
    expect(model.messagesContainerRef.current).toHaveClass('overflow-y-auto')
    expect(model.messagesContainerRef.current).toContainElement(card)
    expect(model.bottomContainerRef.current).not.toContainElement(card)
  })

  it('uses the same admitted Ask actions for the empty state and placeholder, and neither in another activity', () => {
    const actions = getWorkspaceToolActions('leads')
    const view = () => <SimpleMessagesView suggestedActions={actions} />
    const { rerender } = render(view())
    expect(screen.getByRole('textbox')).toHaveAttribute('placeholder', actions[0].label)
    fireEvent.click(screen.getByRole('button', { name: actions[0].label }))
    expect(model.setMessage).toHaveBeenCalledWith(actions[0].prompt)
    expect(model.handleSendMessage).not.toHaveBeenCalled()
    model.selectedActivity = 'generate-image'
    rerender(view())
    expect(screen.queryByRole('button', { name: actions[0].label })).toBeNull()
    expect(screen.getByRole('textbox')).not.toHaveAttribute('placeholder', actions[0].label)
  })

  it('forwards draft edits and sends through the model', async () => {
    model.message = 'Review our product positioning'
    render(<SimpleMessagesView />)
    const textbox = screen.getByRole('textbox')
    expect(textbox).toHaveValue('Review our product positioning')
    fireEvent.change(textbox, { target: { value: 'Review our pricing' } })
    expect(model.handleMessageChange).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(model.handleSendMessage).toHaveBeenCalledWith(expect.any(Function), undefined, true))
  })

  it('disables the composer while an agent is starting', () => {
    model.isStartingRobot = true
    model.message = 'Draft to retain'
    render(<SimpleMessagesView />)
    expect(screen.getByPlaceholderText('Starting agent...')).toBeDisabled()
    expect(screen.getByRole('textbox')).toHaveValue('Draft to retain')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(model.handleSendMessage).not.toHaveBeenCalled()
  })

  it('does not suggest resuming an apparently paused plan in a busy, non-Ask composer', () => {
    const firstId = '00000000-0000-4000-8000-000000000001'
    const displayedId = '00000000-0000-4000-8000-000000000002'
    const firstPlan = { id: firstId, title: 'Review', status: 'in_progress', plan_type: 'task', priority: 1,
      progress_percentage: 0, steps_completed: 0, steps_total: 1, created_at: '2026-10-01T00:00:00Z' } as const
    model.instancePlans = [firstPlan, { ...firstPlan, id: displayedId, status: 'paused' }]
    model.steps = [{ id: 'step_1', planId: displayedId, title: 'Review the draft', order: 1, status: 'pending' }]
    model.getCurrentStep = () => model.steps[0]
    model.isEmpty = false
    model.showFloatingPlanAppendix = true
    model.isWaitingForResponse = true
    model.turnStatus.phase = 'running'
    model.activeRobotInstance = { id: '00000000-0000-4000-8000-000000000003', status: 'running' }
    model.runningUserLog = { id: 'current', log_type: 'user_action', level: 'info', message: 'Earlier request',
      created_at: '2026-10-02T00:00:00Z', details: { status: 'running' } }
    model.selectedActivity = 'robot'
    model.message = 'Keep my unrelated draft'
    const { rerender } = render(<SimpleMessagesView />)

    for (const expanded of [false, true]) {
      model.isStepIndicatorExpanded = expanded
      rerender(<SimpleMessagesView />)
      expect(screen.getByText('Paso 1 de 1')).toBeVisible()
      expect(screen.queryByText(`Resume plan ${displayedId}`)).not.toBeInTheDocument()
      expect(screen.getByRole('textbox')).toHaveValue('Keep my unrelated draft')
    }
    expect(model.setMessage).not.toHaveBeenCalled()
    expect(model.handleMessageChange).not.toHaveBeenCalled()
    expect(model.setSelectedActivity).not.toHaveBeenCalled()
    expect(model.handleSendMessage).not.toHaveBeenCalled()
    expect(model.sendNow).not.toHaveBeenCalled()
    expect(model.cancelPlan).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('renders the sent message and thinking state for a new agent', () => {
    model.isEmpty = false
    model.hasMessageBeenSent = true
    model.lastUserMessage = 'Review our product positioning'
    model.isNewMakinaThinking = true
    render(<SimpleMessagesView />)
    expect(screen.getByText('Review our product positioning')).toBeInTheDocument()
    expect(screen.getByText('Thinking')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('How can I help you today?')).toBeEnabled()
  })

  it('preserves the latest-button row when reaching the bottom of the conversation', () => {
    model.isEmpty = false
    model.showJumpToLatest = true
    const { rerender } = render(<SimpleMessagesView />)
    const button = screen.getByRole('button', { name: 'Jump to latest log' })
    const row = button.parentElement!
    const bottomContainer = model.bottomContainerRef.current!
    const children = Array.from(bottomContainer.children)

    fireEvent.click(button)
    expect(model.jumpToLatestLogs).toHaveBeenCalledTimes(1)

    model.showJumpToLatest = false
    rerender(<SimpleMessagesView />)

    expect(bottomContainer).toContainElement(row)
    expect(Array.from(bottomContainer.children)).toEqual(children)
    // Opacity also hides descendants forced visible by global Safari icon rules.
    expect(row).toHaveClass('flex', 'shrink-0', 'invisible', 'opacity-0', 'pointer-events-none')
    expect(row).not.toHaveClass('hidden')
    expect(row).toHaveAttribute('aria-hidden', 'true')
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('tabindex', '-1')
    expect(screen.queryByRole('button', { name: 'Jump to latest log' })).not.toBeInTheDocument()
    fireEvent.click(button)
    expect(model.jumpToLatestLogs).toHaveBeenCalledTimes(1)

    model.showJumpToLatest = true
    rerender(<SimpleMessagesView />)

    expect(screen.getByRole('button', { name: 'Jump to latest log' })).toBe(button)
    expect(row).not.toHaveClass('invisible', 'pointer-events-none')
    expect(row).toHaveAttribute('aria-hidden', 'false')
    expect(button).toBeEnabled()
    expect(button).toHaveAttribute('tabindex', '0')
  })

  it('reserves the latest-button row from the first non-empty render, but not in an empty chat', () => {
    const { rerender } = render(<SimpleMessagesView />)
    expect(screen.queryByText('Latest')).not.toBeInTheDocument()

    model.isEmpty = false
    rerender(<SimpleMessagesView />)

    const row = screen.getByText('Latest').parentElement!
    expect(model.bottomContainerRef.current).toContainElement(row)
    expect(row).toHaveClass('invisible', 'shrink-0')
    expect(row).toHaveAttribute('aria-hidden', 'true')
  })

  it.each(['thinking', 'streaming', 'tool'])('uses only the current process indicator during %s', (activity) => {
    model.isEmpty = false
    model.shouldShowNewMakina = false
    model.isWaitingForResponse = true
    model.isNewMakinaThinking = true
    model.isInstanceRunning = true
    const userAction: InstanceLog = {
      id: 'user-current', log_type: 'user_action', level: 'info', message: 'Hello',
      created_at: '2026-10-14T12:00:00Z',
      details: { status: 'running', prompt_source: 'assistant_route', request_id: 'current' },
    }
    const processLogs: InstanceLog[] = [
      { id: 'thinking-current', log_type: 'thinking', level: 'info', message: '', created_at: '2026-10-14T12:00:01Z', details: { request_id: 'current' } },
    ]
    if (activity !== 'thinking') {
      processLogs.push({
        id: 'activity-current', log_type: activity === 'tool' ? 'tool_call' : 'agent_action',
        level: 'info', message: activity === 'tool' ? '' : 'Hello back!',
        tool_name: activity === 'tool' ? 'webSearch' : undefined,
        created_at: '2026-10-14T12:00:02Z',
        details: { request_id: 'current', response_type: activity === 'tool' ? 'assistant_tool_call' : 'assistant_step', streaming: activity === 'streaming' },
      })
    }
    model.processedTimeline = groupTimelineProcess([userAction, ...processLogs].map(data => ({ type: 'log', timestamp: data.created_at, data })))
    model.lastProcessGroupId = 'process-thinking-current'
    const { container, rerender } = render(<SimpleMessagesView />)

    expect(container.querySelectorAll('.animate-spin')).toHaveLength(1)
    const activityButton = screen.getByTitle('Show thought process')
    expect(activityButton.querySelector('.animate-spin')).toBeInTheDocument()
    if (activity === 'thinking') {
      expect(screen.getAllByText('Thinking')).toHaveLength(1)
    } else {
      expect(screen.queryByText('Thinking')).not.toBeInTheDocument()
    }

    const nextUserAction: InstanceLog = {
      ...userAction, id: 'user-next', message: 'Next question', created_at: '2026-10-14T12:00:03Z',
      details: { status: 'sending', request_id: 'next', optimistic: true },
    }
    model.processedTimeline = [...model.processedTimeline, { type: 'log', timestamp: nextUserAction.created_at, data: nextUserAction }]
    rerender(<SimpleMessagesView />)
    expect(screen.getAllByText('Thinking')).toHaveLength(1)
    expect(activityButton.querySelector('.animate-spin')).not.toBeInTheDocument()
    expect(container.querySelectorAll('.animate-spin')).toHaveLength(1)
  })

  it('keeps the fallback indicator while waiting after a settled historical process', () => {
    model.isEmpty = false
    model.shouldShowNewMakina = false
    model.isWaitingForResponse = true
    model.isInstanceRunning = true
    const logs: InstanceLog[] = [
      { id: 'user-old', log_type: 'user_action', level: 'info', message: 'Earlier question', created_at: '2026-10-14T12:00:00Z', details: { request_id: 'old', status: 'completed', prompt_source: 'assistant_route' } },
      { id: 'thinking-old', log_type: 'thinking', level: 'info', message: '', created_at: '2026-10-14T12:00:01Z', details: { request_id: 'old' } },
      { id: 'answer-old', log_type: 'agent_action', level: 'info', message: 'Earlier answer', created_at: '2026-10-14T12:00:02Z', details: { request_id: 'old', response_type: 'assistant_step' } },
    ]
    model.processedTimeline = groupTimelineProcess(logs.map(data => ({ type: 'log', timestamp: data.created_at, data })))
    model.lastProcessGroupId = 'process-thinking-old'
    const { container, rerender } = render(<SimpleMessagesView />)
    expect(screen.getAllByText('Thinking')).toHaveLength(1)
    expect(screen.getByTitle('Show thought process').querySelector('.animate-spin')).not.toBeInTheDocument()
    expect(container.querySelectorAll('.animate-spin')).toHaveLength(1)

    model.isWaitingForResponse = false
    model.isInstanceRunning = false
    rerender(<SimpleMessagesView />)
    expect(screen.queryByText('Thinking')).not.toBeInTheDocument()
    expect(container.querySelectorAll('.animate-spin')).toHaveLength(0)
  })

  it.each(['requirement', 'error'])('keeps earlier pages reachable from a %s page without scrolling', kind => {
    showSavedHistory()
    model.hasMoreLogs = true
    const details = { execution_mode: 'requirement', requirement_id: 'audit', execution_generation: 7, session_id: 'session' }
    const data = kind === 'error' ? { ...savedReply, log_type: 'error', level: 'error' } : { ...savedReply, details }
    model.processedTimeline = groupTimelineProcess([{ type: 'log', timestamp: savedReply.created_at, data }])
    model.latestRequirementStatus = { requirements: { id: 'audit', status: 'in-progress', execution_generation: 7 } }
    render(<SimpleMessagesView />)
    expect(screen.getByText(kind === 'error' ? savedReply.message : 'Working · 1 step · <1s')).toBeVisible()
    expect(screen.queryByTitle('Show thought process')).toBeNull()
    fireEvent.click(history().getByRole('button', { name: 'Load earlier messages' }))
    expect(model.loadEarlier).toHaveBeenCalledTimes(1)
  })
  it('keeps stable timeline anchors when older logs are prepended', () => {
    const entry = (id: string) => ({
      type: 'log' as const,
      timestamp: '2026-09-30T10:00:00Z',
      data: { id, log_type: 'agent_action', level: 'info', message: id, created_at: '2026-09-30T10:00:00Z' },
    })
    model.isEmpty = false
    model.shouldShowNewMakina = false
    model.processedTimeline = [entry('latest-log')]
    const { rerender } = render(<SimpleMessagesView />)
    const anchor = screen.getByText('latest-log').closest('[data-timeline-item-id]')
    expect(anchor).toHaveAttribute('data-timeline-item-id', 'log-latest-log')

    model.processedTimeline = [entry('older-log'), entry('latest-log')]
    rerender(<SimpleMessagesView />)
    expect(screen.getByText('latest-log').closest('[data-timeline-item-id]')).toBe(anchor)
    expect(screen.getByText('older-log').closest('[data-timeline-item-id]'))
      .toHaveAttribute('data-timeline-item-id', 'log-older-log')
  })
})
