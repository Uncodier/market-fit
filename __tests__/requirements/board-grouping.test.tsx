import { fireEvent, render, screen, within } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { KanbanView } from '@/app/requirements/kanban-view'
import type { Requirement } from '@/app/requirements/types'

it('preserves collapsed status navigation and never writes a priority when regrouping requirements', () => {
  const rows: Requirement[] = (['medium', 'high', 'medium'] as const).map((priority, i) => ({ id: String(i), title: `Req ${i}`,
    description: '', status: i === 2 ? 'done' : 'backlog', completionStatus: 'pending', priority, type: 'task', source: '',
    budget: null, createdAt: '', segments: [] }))
  const update = jest.fn(), open = jest.fn()
  const original = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = jest.fn()
  try {
    const { container } = render(<LocalizationProvider preferredLocale="en"><KanbanView requirements={rows} segments={[]}
      emptyTitle="No rows" emptyDescription="" onRequirementClick={open} onUpdateRequirementStatus={update} /></LocalizationProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    fireEvent.click(screen.getByText('Req 1'))
    expect(open).toHaveBeenLastCalledWith(rows[1], rows.slice(0, 2))
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Group by' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('option', { name: 'Priority' }))
    expect(container.querySelector('[data-rfd-drag-handle-draggable-id]')).toBeNull()
    fireEvent.click(within(screen.getByRole('region', { name: 'Medium' })).getByText('Req 2'))
    expect(open).toHaveBeenLastCalledWith(rows[2], [rows[1], rows[0], rows[2]])
    expect(update).not.toHaveBeenCalled()
  } finally { HTMLElement.prototype.scrollIntoView = original }
})