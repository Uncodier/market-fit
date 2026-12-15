import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { InstanceModals } from '@/app/robots/instance-modals'
import { listInstanceMembers, setInstanceMemberAccess, type InstanceMember } from '@/lib/robots/instance-members'

let mockUser: string | null = 'manager'
let mockRevision: number | null = 1
jest.mock('@/app/hooks/use-auth', () => ({ useAuth: () => ({ user: mockUser && { id: mockUser }, isLoading: false }) }))
jest.mock('@/app/context/robot-dashboard-scope', () => ({ useRobotDashboardScope: () => mockRevision === null ? null : { actorId: 'manager', siteId: 'site-a', revision: mockRevision } }))
jest.mock('@/app/components/robots/DeleteRobotModal', () => ({ DeleteRobotModal: () => null }))
jest.mock('@/app/components/robots/InstanceBrowserModal', () => ({ InstanceBrowserModal: () => null }))
jest.mock('@/lib/robots/instance-members', () => ({ listInstanceMembers: jest.fn(), setInstanceMemberAccess: jest.fn() }))
const list = jest.mocked(listInstanceMembers), change = jest.mocked(setInstanceMemberAccess)
const member: InstanceMember = { userId: 'member-a', name: 'Avery', hasAccess: false, explicitAccess: false, canManage: true }
const instance = { id: 'robot', site_id: 'site-a', name: 'Original' }
const nameUpdate = jest.fn(), close = jest.fn()

function edit(requirement = '') {
  const props = { isSiteContextReady: true, currentSite: { id: 'site-a' }, allInstances: [{ ...instance, requirement_title: requirement }],
    isEditModalOpen: true, editingInstanceId: 'robot', editingName: 'Updated', setIsEditModalOpen: close, handleInstanceNameUpdate: nameUpdate,
  } as unknown as React.ComponentProps<typeof InstanceModals>
  const view = render(<InstanceModals {...props} />)
  return () => view.rerender(<InstanceModals {...props} />)
}
beforeEach(() => { jest.clearAllMocks(); list.mockReset(); change.mockReset(); mockUser = 'manager'; mockRevision = 1 })

it('keeps grants immediate and independent of name changes, even for a requirement-owned name', async () => {
  list.mockResolvedValueOnce([member]).mockResolvedValueOnce([{ ...member, explicitAccess: true, hasAccess: true }])
  change.mockResolvedValue(undefined)
  edit('Requirement title')
  const grant = await screen.findByRole('button', { name: 'Grant access to Avery' })
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveAttribute('readonly')
  expect(screen.getByRole('button', { name: 'Save name' })).toBeDisabled()
  fireEvent.click(grant)
  expect(await screen.findByRole('button', { name: 'Remove grant for Avery' })).toBeVisible()
  expect(change.mock.calls).toEqual([['robot', 'member-a', true]])
  expect(list.mock.calls).toEqual([['robot'], ['robot']])
  expect(nameUpdate).not.toHaveBeenCalled()
})

it('renames an editable robot without a permission mutation', async () => {
  list.mockResolvedValue([member])
  edit()
  await screen.findByRole('button', { name: 'Grant access to Avery' })
  fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
  expect(nameUpdate).toHaveBeenCalledWith('robot', 'Updated')
  expect(close).toHaveBeenCalledWith(false)
  expect(change).not.toHaveBeenCalled()
})

it('masks a retired roster immediately and rejects late management data after the actor or permission scope changes', async () => {
  let resolveRetired!: (rows: InstanceMember[]) => void
  list.mockResolvedValueOnce([member]).mockReturnValueOnce(new Promise(done => { resolveRetired = done }))
    .mockResolvedValueOnce([{ ...member, name: 'New scope member', hasAccess: true, canManage: false }])
  const update = edit()
  await screen.findByRole('button', { name: 'Grant access to Avery' })
  mockRevision = 2; update()
  expect(screen.queryByText('Avery')).toBeNull()
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
  mockUser = 'different-account'; update()
  expect(screen.queryByRole('region', { name: 'Allowed members' })).toBeNull()
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('')
  expect(screen.getByRole('button', { name: 'Save name' })).toBeDisabled()
  mockRevision = null; mockUser = 'manager'; update()
  expect(list).toHaveBeenCalledTimes(2)
  mockRevision = 3; update()
  expect(await screen.findByText('New scope member')).toBeVisible()
  await act(async () => resolveRetired([member]))
  expect(screen.queryByText('Avery')).toBeNull()
  expect(screen.queryByRole('button', { name: /Grant access to|Remove grant for/ })).toBeNull()
  expect(change).not.toHaveBeenCalled()
})