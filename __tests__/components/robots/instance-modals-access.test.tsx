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

function openDialog(mode: 'rename' | 'settings', requirement = '') {
  const props = { isSiteContextReady: true, currentSite: { id: 'site-a' }, allInstances: [{ ...instance, requirement_title: requirement }],
    instanceDialog: { mode, id: 'robot' }, setInstanceDialog: close, handleInstanceNameUpdate: nameUpdate,
  } as unknown as React.ComponentProps<typeof InstanceModals>
  const view = render(<InstanceModals {...props} />)
  return () => view.rerender(<InstanceModals {...props} />)
}
beforeEach(() => { jest.clearAllMocks(); list.mockReset(); change.mockReset(); mockUser = 'manager'; mockRevision = 1 })

it('keeps grants immediate and independent of name changes, even for a requirement-owned name', async () => {
  list.mockResolvedValueOnce([member]).mockResolvedValueOnce([{ ...member, explicitAccess: true, hasAccess: true }])
  change.mockResolvedValue(undefined)
  openDialog('settings', 'Requirement title')
  expect(screen.getByRole('dialog', { name: 'Instance settings' })).toBeVisible()
  const grant = await screen.findByRole('button', { name: 'Grant access to Avery' })
  expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Save name' })).toBeNull()
  fireEvent.click(grant)
  expect(await screen.findByRole('button', { name: 'Remove grant for Avery' })).toBeVisible()
  expect(change.mock.calls).toEqual([['robot', 'member-a', true]])
  expect(list.mock.calls).toEqual([['robot'], ['robot']])
  expect(nameUpdate).not.toHaveBeenCalled()
})

it('waits for rename confirmation and ignores duplicate submissions without touching member access', async () => {
  let confirm!: () => void
  nameUpdate.mockReturnValueOnce(new Promise<void>(resolve => { confirm = resolve }))
  openDialog('rename')
  expect(screen.getByRole('dialog', { name: 'Rename instance' })).toBeVisible()
  const name = screen.getByRole('textbox', { name: 'Name' }), save = screen.getByRole('button', { name: 'Save name' })
  expect(name).toHaveValue('Original')
  expect(save).toBeDisabled()
  fireEvent.change(name, { target: { value: ' ' } })
  expect(save).toBeDisabled()
  fireEvent.change(name, { target: { value: ' Updated ' } })
  fireEvent.click(save)
  expect(nameUpdate).toHaveBeenCalledWith('robot', 'Updated', expect.any(AbortSignal))
  expect(close).not.toHaveBeenCalled()
  expect(save).toBeDisabled()
  fireEvent.submit(save.closest('form')!)
  expect(nameUpdate).toHaveBeenCalledTimes(1)
  await act(async () => confirm())
  expect(close).toHaveBeenCalledWith(null)
  expect(list).not.toHaveBeenCalled()
  expect(change).not.toHaveBeenCalled()
})

it('keeps the draft and shows an unconfirmed rename without closing or replaying it', async () => {
  nameUpdate.mockRejectedValueOnce(new Error('Not confirmed'))
  const rerender = openDialog('rename')
  const name = screen.getByRole('textbox', { name: 'Name' })
  fireEvent.change(name, { target: { value: 'New draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/could not be confirmed/i)
  rerender()
  expect(name).toHaveValue('New draft')
  expect(name).toBeEnabled()
  expect(nameUpdate).toHaveBeenCalledTimes(1)
  expect(close).not.toHaveBeenCalled()
})

it('does not close a replacement dialog when a retired rename completes', async () => {
  let confirm!: () => void
  nameUpdate.mockReturnValueOnce(new Promise<void>(resolve => { confirm = resolve }))
  const rerender = openDialog('rename')
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Old draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
  mockRevision = 2
  rerender()
  expect(nameUpdate.mock.calls[0][2].aborted).toBe(true)
  await act(async () => confirm())
  expect(close).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Name')).toHaveValue('Original')
})

it('cannot open Rename for a requirement-owned name', () => {
  openDialog('rename', 'Requirement title')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(nameUpdate).not.toHaveBeenCalled()
})

it('masks a retired roster immediately and rejects late management data after the actor or permission scope changes', async () => {
  let resolveRetired!: (rows: InstanceMember[]) => void
  list.mockResolvedValueOnce([member]).mockReturnValueOnce(new Promise(done => { resolveRetired = done }))
    .mockResolvedValueOnce([{ ...member, name: 'New scope member', hasAccess: true, canManage: false }])
  const update = openDialog('settings')
  await screen.findByRole('button', { name: 'Grant access to Avery' })
  mockRevision = 2; update()
  expect(screen.queryByText('Avery')).toBeNull()
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
  mockUser = 'different-account'; update()
  expect(screen.queryByRole('region', { name: 'Allowed members' })).toBeNull()
  expect(screen.queryByRole('dialog')).toBeNull()
  mockRevision = null; mockUser = 'manager'; update()
  expect(list).toHaveBeenCalledTimes(2)
  mockRevision = 3; update()
  expect(await screen.findByText('New scope member')).toBeVisible()
  await act(async () => resolveRetired([member]))
  expect(screen.queryByText('Avery')).toBeNull()
  expect(screen.queryByRole('button', { name: /Grant access to|Remove grant for/ })).toBeNull()
  expect(change).not.toHaveBeenCalled()
})