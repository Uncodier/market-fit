import { fireEvent, render, screen } from '@testing-library/react'
import { TaskSelectionAvatar } from '@/app/control-center/components/TaskSelectionAvatar'
import { TaskPersonAvatar } from '@/app/control-center/components/TaskPersonAvatar'
import { TaskItem } from '@/app/control-center/components/task-calendar-item'

it('uses assignee initials, then the lead, then a visible person without losing selection', () => {
  const onToggle = jest.fn()
  const props = { isSelected: false, onToggle }
  const { rerender, container } = render(<TaskSelectionAvatar {...props} assigneeName="  Ana   Luisa " leadName="Sam" />)
  expect(screen.getByText('AL')).toBeVisible()
  rerender(<TaskSelectionAvatar {...props} assigneeName="  " leadName="Sam Davis" />)
  expect(screen.getByText('SD')).toBeVisible()
  rerender(<TaskSelectionAvatar {...props} leadName="  " />)
  const fallback = screen.getByText('👤')
  expect(fallback).not.toHaveClass('text-transparent')
  fireEvent.click(fallback)
  expect(onToggle).toHaveBeenCalledTimes(1)
  rerender(<TaskSelectionAvatar {...props} isSelected assigneeAvatarUrl="/avatar.jpg" />)
  expect(container.querySelector('svg')).toBeInTheDocument()
  expect(screen.queryByText('👤')).toBeNull()
})

it('keeps initials while loading or after a failed image, and removes the photo when the person changes', () => {
  const image = document.createElement('img')
  const createImage = jest.spyOn(window, 'Image').mockImplementation(() => image)
  try {
    const { rerender } = render(<TaskPersonAvatar name="Mia Carter" src="/profile.jpg" />)
    expect(screen.getByText('MC')).toBeVisible()
    fireEvent.error(image)
    expect(screen.getByText('MC')).toBeVisible()
    fireEvent.load(image)
    expect(screen.getByRole('img', { name: 'Mia Carter' })).toBeVisible()
    rerender(<TaskPersonAvatar name="   " src="   " />)
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText('👤')).toBeVisible()
  } finally {
    createImage.mockRestore()
  }
})

it('uses the lead first in the calendar and handles missing contact names', () => {
  const task = { id: 'task', site_id: 'site', title: 'Demo', description: null, serial_id: 'T-1', status: 'pending' as const,
    created_at: '2026-11-01', updated_at: '2026-11-01', scheduled_date: '2026-11-01', priority: 1 }
  const onClick = jest.fn()
  const { rerender } = render(<TaskItem task={{ ...task, leadName: 'Lee Park', assigneeName: 'Ana' }} onClick={onClick} />)
  expect(screen.getByText('LP')).toBeVisible()
  rerender(<TaskItem task={{ ...task, leadName: ' ', assigneeName: 'Ana' }} onClick={onClick} />)
  expect(screen.getByText('A')).toBeVisible()
  rerender(<TaskItem task={task} onClick={onClick} />)
  expect(screen.getByText('👤')).toBeVisible()
})