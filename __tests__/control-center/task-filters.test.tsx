import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { TASK_TYPES } from '@/app/leads/types'
import { TaskSidebar } from '@/app/control-center/components/TaskSidebar'
import { TaskFilterModal } from '@/app/control-center/components/TaskFilterModal'
import { TaskPageHeader } from '@/app/control-center/components/TaskPageHeader'
import type { ExtendedTask } from '@/app/control-center/hooks/useControlCenterData'
import { emptyTaskFilters, filterTasks } from '@/app/control-center/task-filters'

const base: ExtendedTask = {
  id: 'a', site_id: 'site', serial_id: 'T-1', title: 'Send quote', description: null,
  status: 'pending', priority: 2, scheduled_date: '2026-10-01', created_at: '2026-10-01', updated_at: '2026-10-01',
  stage: 'decision', type: 'email', assignee: 'member-a', assigneeName: 'Ana', lead_id: 'l', leadName: 'Lee', category_id: 'sales',
}
const tasks: ExtendedTask[] = [
  base,
  { ...base, id: 'b', title: 'Check quote', status: 'completed', type: 'call' },
  { ...base, id: 'c', title: 'Intro', stage: 'awareness', type: 'demo', assignee: 'member-b', assigneeName: 'Sam' },
  { ...base, id: 'd', title: 'Remind', type: undefined, stage: undefined, assignee: undefined, assigneeName: undefined },
]

function Filters() {
  const [filters, setFilters] = useState(emptyTaskFilters)
  const [open, setOpen] = useState(false)
  const { rows, counts } = filterTasks(tasks, filters, '')
  const props = { tasks, filters, categories: [{ id: 'sales', name: 'Sales', icon: '💼' }], onChange: setFilters }
  return <LocalizationProvider preferredLocale="en">
    <TaskPageHeader isMobile={false} isSidebarCollapsed={false} toggleSidebar={jest.fn()} sidebarLeft="0px"
      leftContent={null} rightContent={null} viewContent={null} dueDate={filters.dueDate}
      onDueDateChange={dueDate => setFilters({ ...filters, dueDate })} />
    <TaskSidebar {...props} isCollapsed={false} hasSearch={false} total={filters.dueDate ? 6 : 12} matched={rows.length} counts={counts}
      onReset={() => setFilters(emptyTaskFilters())} />
    <button onClick={() => setOpen(true)}>More</button>
    {open && <TaskFilterModal {...props} onClose={() => setOpen(false)} />}
    <output>{rows.map(task => task.id).join(',')}</output>
  </LocalizationProvider>
}

it('puts fixed types inside the last collapsed filter and combines groups without hiding alternatives', () => {
  render(<Filters />)
  const sidebar = within(screen.getByRole('complementary'))
  const button = (name: string) => sidebar.getByRole('button', { name })
  expect(sidebar.queryByText('Email')).not.toBeInTheDocument()
  expect(button('Task Types')).toHaveAttribute('aria-expanded', 'false')
  expect(sidebar.getAllByRole('button').at(-1)).toBe(button('Task Types'))
  expect(button('Team Member')).toHaveAttribute('aria-expanded', 'true')
  expect(button('All Tasks')).toHaveTextContent('📋')
  expect(button('Team Member')).toHaveTextContent('👥')
  expect(button('Pending')).toHaveTextContent('⏳')
  fireEvent.click(button('Ana'))
  expect(button('Pending')).toHaveTextContent('1')
  fireEvent.click(button('Pending'))
  expect(screen.getByRole('status')).toHaveTextContent(/^a$/)
  expect(button('Completed')).toHaveTextContent('1')
  fireEvent.click(button('Completed'))
  expect(screen.getByRole('status')).toHaveTextContent('a,b')
  for (const name of ['Stage', 'Decision', 'Lead', 'Lee', 'Category', 'Sales', 'Task Types', 'Call']) fireEvent.click(button(name))
  expect(button('Decision')).toHaveTextContent('🎯')
  expect(button('Sales')).toHaveTextContent('💼')
  expect(button('Call')).toHaveTextContent('📞')
  expect(button('Email')).toHaveTextContent('📧')
  expect(screen.getByRole('status')).toHaveTextContent(/^b$/)
  fireEvent.click(button('Clear Task Types'))
  expect(screen.getByRole('status')).toHaveTextContent('a,b')
  fireEvent.click(button('All Tasks'))
  expect(screen.getByRole('status')).toHaveTextContent('a,b,c,d')
  fireEvent.click(button('Unassigned'))
  expect(screen.getByRole('status')).toHaveTextContent(/^d$/)
})

it('expands all task types inline without search, nested scrolling or pagination', () => {
  const rows = TASK_TYPES.map(({ id }) => ({ ...base, id, type: id }))
  const onChange = jest.fn()
  render(<LocalizationProvider preferredLocale="en">
    <TaskSidebar tasks={rows} filters={emptyTaskFilters()} categories={[]} onChange={onChange}
      isCollapsed={false} hasSearch={false} total={rows.length} matched={rows.length} onReset={jest.fn()} />
  </LocalizationProvider>)
  const toggle = screen.getByRole('button', { name: 'Task Types' })
  fireEvent.click(toggle)
  const group = screen.getByRole('group', { name: 'Task Types' })
  expect(within(group).queryByRole('textbox')).toBeNull()
  expect(group.querySelector('.overflow-y-auto')).toBeNull()
  expect(within(group).getAllByRole('button')).toHaveLength(TASK_TYPES.length)
  fireEvent.click(within(group).getByRole('button', { name: 'Website Visit' }))
  expect(onChange).toHaveBeenCalledWith({ ...emptyTaskFilters(), type: ['website_visit'] })
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
})

it('keeps the toolbar date picker separate from the sidebar and the dialog and clears each independently', () => {
  render(<Filters />)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  const sidebar = within(screen.getByRole('complementary'))
  const counter = sidebar.getByText('4/12')
  expect(counter).toBeVisible()
  const allTasks = sidebar.getByRole('button', { name: 'All Tasks' })
  expect(allTasks.parentElement).toHaveClass('h-[var(--workspace-header-height)]', 'items-center')
  expect(allTasks).toContainElement(counter)
  expect(sidebar.queryByText('Filters')).toBeNull()
  expect(sidebar.getByText('Results:')).toHaveClass('sr-only')
  expect(screen.queryByText(/Tasks loaded/)).toBeNull()
  click('Ana')
  expect(sidebar.getByText('2/12')).toBeVisible()
  expect(within(screen.getByRole('complementary')).queryByRole('button', { name: 'Select date range' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Select date range' })).toHaveAttribute('data-date-range-trigger')
  click('Select date range')
  fireEvent.click(screen.getByText('Today'))
  expect(sidebar.getByText('2/6')).toBeVisible()
  expect(screen.queryByText(/Tasks loaded/)).toBeNull()
  click('More')
  expect(screen.getByLabelText('Active Filters')).toHaveTextContent('1')
  expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Select date range' })).toBeNull()
  click('Reset')
  click('Apply Filters')
  expect(sidebar.getByText('4/6')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Ana' })).toHaveAttribute('aria-pressed', 'false')
  expect(screen.getByRole('button', { name: 'Clear Due Date' })).toBeVisible()
  click('Ana')
  click('Clear Due Date')
  expect(sidebar.getByText('2/12')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Ana' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(within(allTasks).getByText('2/12'))
  expect(allTasks).toHaveAttribute('aria-pressed', 'true')
  expect(within(allTasks).getByText('4/12')).toBeVisible()
})

it('shares selections with the dialog, applies only on submit and preserves missing values', () => {
  render(<Filters />)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  click('Unassigned')
  click('More')
  expect(screen.getByLabelText('Active Filters')).toHaveTextContent('1')
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Unassigned' })).toHaveAttribute('aria-pressed', 'true')
  click('Reset')
  click('Cancel')
  expect(screen.getByRole('status')).toHaveTextContent(/^d$/)
  click('More')
  click('Reset')
  click('Task Types')
  click('Email')
  click('Apply Filters')
  expect(screen.getByRole('status')).toHaveTextContent(/^a$/)
  click('Task Types')
  expect(screen.getByRole('button', { name: 'Email' })).toHaveAttribute('aria-pressed', 'true')
})

it('searches members beyond the first page of directory results without changing the task search', () => {
  const users = Array.from({ length: 40 }, (_, index) => ({ id: String(index), name: `Member ${index}` }))
  const onChange = jest.fn()
  render(<LocalizationProvider preferredLocale="en">
    <TaskFilterModal tasks={tasks} filters={emptyTaskFilters()} categories={[]} users={users} onChange={onChange} onClose={jest.fn()} />
  </LocalizationProvider>)
  expect(screen.queryByText('Member 39')).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole('textbox', { name: 'Search Team Member' }), { target: { value: 'member 39' } })
  fireEvent.click(screen.getByRole('button', { name: 'Member 39' }))
  expect(onChange).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Apply Filters' }))
  expect(onChange).toHaveBeenCalledWith({ ...emptyTaskFilters(), assigneeId: ['39'] })
})

it('counts only searched tasks, separates missing stage from legacy values and matches members by id', () => {
  const rows = [...tasks, { ...base, id: 'e', stage: undefined, rawStage: 'archived', assignee: 'other' }]
  const filtered = filterTasks(rows, { ...emptyTaskFilters(), assigneeId: ['member-a'], type: ['call', 'email'] }, ' QUOTE ')
  expect(filtered.rows.map(task => task.id)).toEqual(['a', 'b'])
  expect(filtered.counts.assigneeId.get('other')).toBe(1)
  expect(filtered.counts.assigneeId.has('member-b')).toBe(false)
  expect(filtered.matchedByStatus).toEqual({ pending: 1, completed: 1 })
  expect(filterTasks(rows, { ...emptyTaskFilters(), stage: [''] }, '').rows.map(task => task.id)).toEqual(['d'])
})