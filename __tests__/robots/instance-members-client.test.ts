import { listInstanceMembers, notifyInstanceMention, setInstanceMemberAccess } from '@/lib/robots/instance-members'

const mockRpc = jest.fn()
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc: mockRpc }) }))
const member = '2c09555c-57f3-4984-b5bd-33988314a188'
beforeEach(() => mockRpc.mockReset())

it('maps effective access separately from explicit access and actor management authority', async () => {
  mockRpc.mockResolvedValue({ data: [{ user_id: member, display_name: 'Avery', has_access: true, explicit_access: false, can_manage: false }] })
  await expect(listInstanceMembers('instance')).resolves.toEqual([
    { userId: member, name: 'Avery', hasAccess: true, explicitAccess: false, canManage: false },
  ])
  expect(mockRpc).toHaveBeenCalledWith('list_instance_access_members', { p_instance_id: 'instance' })
})

it('does not treat incomplete permission data as an editable roster', async () => {
  mockRpc.mockResolvedValue({ data: [{ user_id: member, display_name: 'Avery' }] })
  await expect(listInstanceMembers('instance')).rejects.toThrow('Could not load instance members')
})

it('sends only the instance, recipient, saved message and explicit confirmation to the mention RPC', async () => {
  mockRpc.mockResolvedValue({ data: null, error: null })
  await notifyInstanceMention('instance', 'saved-log', member, false)
  expect(mockRpc).toHaveBeenCalledWith('notify_instance_mention', {
    p_instance_id: 'instance', p_log_id: 'saved-log', p_user_id: member, p_extend_access: false,
  })
  await setInstanceMemberAccess('instance', member, false)
  expect(mockRpc).toHaveBeenCalledWith('set_instance_member_access', { p_instance_id: 'instance', p_user_id: member, p_granted: false })
})

it('surfaces a database refusal without exposing backend details or attempting a fallback', async () => {
  mockRpc.mockResolvedValue({ error: { message: 'internal diagnostics' } })
  await expect(notifyInstanceMention('instance', 'saved-log', member, true)).rejects.toThrow('Could not deliver the mention')
  await expect(setInstanceMemberAccess('instance', member, true)).rejects.toThrow('Could not change instance access')
  expect(mockRpc).toHaveBeenCalledTimes(2)
})