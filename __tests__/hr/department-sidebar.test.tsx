import { fireEvent, render, screen, within } from '@testing-library/react'
import { DepartmentSidebar } from '@/app/organization-chart/department-sidebar'

jest.mock('@/app/context/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key: string) => ({
    'workforce.org.departments': 'Departments',
    'workforce.org.allDepartments': 'All departments',
  })[key] ?? key }),
}))
jest.mock('@/app/context/PermissionContext', () => ({ useOptionalPermissions: () => null }))

it('uses compact, left-aligned rows without losing the full label or selection', () => {
  const name = 'A department with a name that exceeds the sidebar width'
  const onSelect = jest.fn()
  const props = { departments: [name], onSelect, loading: false, failed: false }
  const { rerender } = render(<DepartmentSidebar {...props} selected={null} />)
  const nav = within(screen.getByRole('navigation', { name: 'Departments' }))
  const all = nav.getByRole('button', { name: 'All departments' })
  const department = nav.getByRole('button', { name })

  expect(all).toHaveAttribute('aria-pressed', 'true')
  expect(department).toHaveClass('rounded-full', 'w-full', 'justify-start')
  expect(department).toHaveStyle({ height: '31.5px', fontSize: '11.3px' })
  expect(department).toHaveAttribute('title', name)
  expect(within(department).getByText(name)).toHaveClass('min-w-0', 'flex-1', 'truncate', 'text-left')
  fireEvent.click(department)
  expect(onSelect).toHaveBeenLastCalledWith(name)

  rerender(<DepartmentSidebar {...props} selected={name} />)
  expect(department).toHaveAttribute('aria-pressed', 'true')
  expect(department).toHaveClass('bg-secondary')
  expect(all).toHaveAttribute('aria-pressed', 'false')
  fireEvent.click(all)
  expect(onSelect).toHaveBeenLastCalledWith(null)
})