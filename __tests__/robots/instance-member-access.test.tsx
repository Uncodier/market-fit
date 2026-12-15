import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { InstanceMemberAccess } from '@/app/components/robots/InstanceMemberAccess'
import { listInstanceMembers, setInstanceMemberAccess } from '@/lib/robots/instance-members'

jest.mock('@/lib/robots/instance-members', () => ({ listInstanceMembers: jest.fn(), setInstanceMemberAccess: jest.fn() }))
const list = jest.mocked(listInstanceMembers), change = jest.mocked(setInstanceMemberAccess)
const alex = { userId: 'alex', name: 'Alex', hasAccess: true, explicitAccess: false, canManage: true }
const morgan = { userId: 'morgan', name: 'Morgan', hasAccess: false, explicitAccess: false, canManage: true }
const shared = { ...morgan, hasAccess: true, explicitAccess: true }
beforeEach(() => { list.mockReset(); change.mockReset() })

it('grants and revokes individual exceptions without offering to remove inherited access', async () => {
  list.mockResolvedValueOnce([alex, morgan]).mockResolvedValueOnce([alex, shared]).mockResolvedValue([alex, morgan])
  render(<InstanceMemberAccess instanceId="robot" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Grant access to Morgan' }))
  expect(change).toHaveBeenCalledWith('robot', 'morgan', true)
  expect(screen.queryByRole('button', { name: 'Remove grant for Alex' })).not.toBeInTheDocument()
  fireEvent.click(await screen.findByRole('button', { name: 'Remove grant for Morgan' }))
  expect(change).toHaveBeenCalledWith('robot', 'morgan', false)
  expect(await screen.findByRole('button', { name: 'Grant access to Morgan' })).toBeEnabled()
})

it('shows allowed members but no mutation controls to a non-manager', async () => {
  list.mockResolvedValue([alex, morgan, { ...shared, name: 'Sam' }].map(m => ({ ...m, canManage: false })))
  render(<InstanceMemberAccess instanceId="robot" />)
  expect(await screen.findByText('Inherited access')).toBeInTheDocument()
  expect(screen.getByText('Sam')).toBeInTheDocument()
  expect(screen.queryByText('Morgan')).not.toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it('reloads from the database rather than showing a failed permission change as saved', async () => {
  list.mockResolvedValue([morgan]); change.mockRejectedValue(new Error('Denied'))
  render(<InstanceMemberAccess instanceId="robot" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Grant access to Morgan' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be confirmed')
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
  expect(await screen.findByRole('button', { name: 'Grant access to Morgan' })).toBeEnabled()
})