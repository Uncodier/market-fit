import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { StepIndicator } from '@/app/components/simple-messages-view/components/StepIndicator'
import { CompletedPlanCard } from '@/app/components/simple-messages-view/components/CompletedPlanCard'
import type { InstancePlan, PlanStep } from '@/app/components/simple-messages-view/types'
import { enqueuePendingWork } from '@/app/components/simple-messages-view/hooks/pending-work'
import { useToast } from '@/app/components/ui/use-toast'
import { createClient } from '@/lib/supabase/client'

jest.mock('@/app/components/simple-messages-view/hooks/pending-work', () => ({ enqueuePendingWork: jest.fn() }))
jest.mock('@/app/components/ui/use-toast', () => ({ useToast: jest.fn() }))
jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
jest.mock('@/app/context/ThemeContext', () => ({ useTheme: () => ({ isDarkMode: false }) }))

const otherId = '00000000-0000-4000-8000-000000000001'
const targetId = '00000000-0000-4000-8000-000000000002'
const targetStep: PlanStep = { planId: targetId, id: 'step_1', order: 1, title: 'Review the draft', status: 'pending' }

function plan(id: string, status: InstancePlan['status']): InstancePlan {
  return { id, status, title: 'Review', plan_type: 'task', priority: 1, progress_percentage: 0,
    steps_completed: 0, steps_total: 1, created_at: '2026-10-01T00:00:00Z', steps: [{ id: 'step_1' }] }
}

function card(expanded: boolean, displayed: InstancePlan): ComponentProps<typeof StepIndicator> {
  return { expanded, allCompleted: false, steps: [targetStep], currentStep: targetStep,
    instancePlans: [plan(otherId, displayed.status === 'in_progress' ? 'paused' : 'in_progress'), displayed],
    onToggleExpanded: jest.fn(), onEditPlan: jest.fn(), onCancelPlan: jest.fn(), onEditStep: jest.fn(),
    onDeleteStep: jest.fn(), onToggleStepStatus: jest.fn(), canEditOrDeleteStep: () => true }
}

const toast = jest.fn()
it('shows the pause reason in the plan timeline as well as the composer', () => {
  render(<CompletedPlanCard plan={{ ...plan(targetId, 'paused'), metadata: { orphan_plan_action_id: otherId },
    completion_reason: 'insufficient_credits' }} />)
  expect(screen.getByText(/add credits before resuming/i)).toBeInTheDocument()
})

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(useToast).mockReturnValue({ toast } as ReturnType<typeof useToast>)
})

describe.each([['collapsed', false], ['expanded', true]] as const)('%s plan card', (_layout, expanded) => {
  it.each([
    ['interrupted', undefined, /execution was interrupted/i, true],
    ['insufficient_credits', 'exhausted', /add credits/i, true],
    ['interrupted', 'running', /could not be confirmed/i, false],
    ['reconciliation_required', undefined, /could not be confirmed/i, false],
  ] as const)('explains %s with a %s checkpoint and only suggests safe resumption', (reason, state, message, resumable) => {
    const displayed = { ...plan(targetId, 'paused'), metadata: { orphan_plan_action_id: otherId }, completion_reason: reason,
      steps: [{ id: 'step_1', result: state ? { assistant_execution: { state } } : null }] }
    render(<StepIndicator {...card(expanded, displayed)} allowAskGuidance />)
    expect(screen.getByRole('status')).toHaveTextContent(message)
    expect(Boolean(screen.queryByText(`Resume plan ${targetId}`))).toBe(resumable)
  })

  it('shows a selectable prompt for the displayed standalone plan when Ask guidance is allowed', () => {
    const props = card(expanded, plan(targetId, 'paused'))
    render(<StepIndicator {...props} allowAskGuidance />)
    const prompt = screen.getByText(`Resume plan ${targetId}`)
    expect(prompt.closest('p')).toHaveTextContent(/idle.*new Ask message/i)
    fireEvent.click(prompt)
    expect(props.onCancelPlan).not.toHaveBeenCalled()
  })

  it('distinguishes a saved step at its retry limit from an unconfirmed operation', () => {
    const displayed = { ...plan(targetId, 'paused'), metadata: { orphan_plan_action_id: otherId },
      steps: [{ id: 'step_1', status: 'in_progress', result: { assistant_execution: { state: 'exhausted', recoveryBudgetExhausted: true } } }] }
    render(<StepIndicator {...card(expanded, displayed)} allowAskGuidance />)
    expect(screen.getByRole('status')).toHaveTextContent(/step retry limit.*latest result was saved/i)
    expect(screen.getByText(`Resume plan ${targetId}`)).toBeInTheDocument()
  })

  it.each([['paused', 'Resume'], ['in_progress', 'Pause'], ['pending', 'Start']] as const)(
    'hides Ask guidance for the displayed %s plan without hiding its steps', (status, action) => {
      const displayed = plan(targetId, status)
      const props = card(expanded, displayed)
      render(<StepIndicator {...props} />)

      expect(screen.getByText('Paso 1 de 1')).toBeInTheDocument()
      expect(screen.queryByText(/new Ask message/i)).not.toBeInTheDocument()
      expect(screen.queryByText(`${action} plan ${targetId}`)).not.toBeInTheDocument()
      expect(screen.queryByText(otherId, { exact: false })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /pause|resume|start plan/i })).not.toBeInTheDocument()
      expect(props.onCancelPlan).not.toHaveBeenCalled()
      expect(props.onEditPlan).not.toHaveBeenCalled()

      if (expanded) {
        fireEvent.click(screen.getByRole('button', { name: 'Edit plan' }))
        expect(props.onEditPlan).toHaveBeenCalledTimes(1)
        expect(props.onEditPlan).toHaveBeenCalledWith(displayed)
      }
      expect(createClient).not.toHaveBeenCalled()
      expect(fetch).not.toHaveBeenCalled()
      expect(enqueuePendingWork).not.toHaveBeenCalled()
      expect(toast).not.toHaveBeenCalled()
    },
  )

  it('does not substitute the other plan when a displayed plan disappears', () => {
    const props = card(expanded, plan(targetId, 'paused'))
    const { rerender } = render(<StepIndicator {...props} />)
    rerender(<StepIndicator {...props} instancePlans={[plan(otherId, 'paused')]} />)
    expect(screen.queryByText(/new Ask message/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /edit plan|cancel plan|resume plan/i })).not.toBeInTheDocument()
  })

  it('does not borrow actions from the other plan when the displayed plan is blocked', () => {
    const props = card(expanded, plan(targetId, 'blocked'))
    render(<StepIndicator {...props} />)
    expect(screen.queryByText(/new Ask message/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /edit plan|pause plan/i })).not.toBeInTheDocument()
    if (expanded) {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel plan' }))
      expect(props.onCancelPlan).toHaveBeenCalledWith(targetId)
    }
  })

  it.each([{ workflow_run:true },{ workflow_template:true },{ requirement_id:otherId }])('does not advertise standalone controls for a managed plan: %j', metadata => {
    render(<StepIndicator {...card(expanded, { ...plan(targetId, 'paused'), metadata })} allowAskGuidance />)
    expect(screen.queryByText(/new Ask message/i)).not.toBeInTheDocument()
  })
})