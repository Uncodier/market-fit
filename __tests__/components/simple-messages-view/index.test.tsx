import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SimpleMessagesView } from '@/app/components/simple-messages-view'
import { useSimpleMessagesView } from '@/app/components/simple-messages-view/use-simple-messages-view'
import { createMessagesViewModel } from './messages-view-fixture'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'
import { groupTimelineProcess } from '@/app/components/simple-messages-view/group-timeline-process'

// Exercise the view and real composer, not network-backed orchestration or ESM markdown parsing.
jest.mock('@/app/components/simple-messages-view/use-simple-messages-view', () => ({
  useSimpleMessagesView: jest.fn(),
}))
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
jest.mock('@/app/components/simple-messages-view/hooks/useRequirementStatus', () => ({
  useRequirementStatus: () => ({ requirementStatuses: [] }),
}))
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

  it('shows a verified connector in the composer without a status banner', () => {
    const id = 'ab1a0a11-0000-4000-8000-000000000001'
    model.connector = { id, name: 'Reporting', toolkit: 'supabase' }
    model.connectorSelection = { ...model.connectorSelection, connector: model.connector, selectedId: id, canSelect: true }
    render(<SimpleMessagesView />)
    expect(screen.getByRole('button', { name: 'Select connector: Reporting · 00000001' })).toBeEnabled()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it.each(['waiting', 'unknown', 'paused', 'stopped', 'cancelled'] as const)(
    'leaves the composer available without a status control, banner or spinner when %s', phase => {
      model.turnStatus.phase = phase
      const { container } = render(<SimpleMessagesView />)
      expect(screen.queryByRole('button', { name: 'Check status' })).not.toBeInTheDocument()
      expect(screen.queryByRole('status')).not.toBeInTheDocument()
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
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Check status' })).not.toBeInTheDocument()

    model.turnStatus.phase = 'completed'
    rerender(<SimpleMessagesView />)
    expect(screen.queryByText('Thinking')).not.toBeInTheDocument()
    expect(container.querySelector('.animate-spin')).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Check status' })).not.toBeInTheDocument()
  })

  it('keeps the link to a recovered conversation without a completion banner', () => {
    model.turnStatus.phase = 'completed'
    model.turnStatus.foundInstance = 'recovered-instance'
    render(<SimpleMessagesView />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open conversation' }))
      .toHaveAttribute('href', '/robots?instance=recovered-instance')
  })

  it('still displays an error when the request fails', () => {
    model.turnStatus.phase = 'failed'
    render(<SimpleMessagesView />)
    expect(screen.getByRole('status')).toHaveTextContent('Your request failed')
    expect(screen.queryByRole('button', { name: 'Check status' })).not.toBeInTheDocument()
  })

  it('still displays a status message when a connector link is unavailable', () => {
    model.connector = { notice: 'This connector link is unavailable.' }
    render(<SimpleMessagesView />)
    expect(screen.getByRole('status')).toHaveTextContent('This connector link is unavailable.')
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

  it('renders the current empty-state prompt when no robot is active', () => {
    render(<SimpleMessagesView />)
    expect(screen.getByRole('textbox')).toHaveAttribute('placeholder', 'Analyze our product-market fit...')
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

  it('keeps plan guidance separate from a busy composer and its existing draft', () => {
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
      const prompt = screen.getByText(`Resume plan ${displayedId}`)
      fireEvent.click(prompt)
      fireEvent.copy(prompt)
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
