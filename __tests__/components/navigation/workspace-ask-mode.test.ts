import { supportsWorkspaceShortcuts } from '@/app/components/screen-assistant/workspace-shortcut-mode'

type Mode = Parameters<typeof supportsWorkspaceShortcuts>[0]
const ordinary: Mode = { selectedActivity: 'ask', connectorSelection: {}, skillSelection: { skill_mode: 'auto', skill_slugs: [] } }

test('workspace Ask presets are not offered for another host or activity', () => {
  expect(supportsWorkspaceShortcuts(ordinary)).toBe(true)
  const incompatible: Partial<Mode>[] = [
    { selectedActivity: 'plan' }, { selectedActivity: 'generate-video' }, { connectorSelection: { selectedId: 'account' } },
    { connector: { notice: 'Checking account' } }, { skillSelection: { skill_mode: 'required', skill_slugs: ['sales'] } },
    { activeRobotInstance: { requirement_id: 'linked' } }, { activeRobotInstance: { is_archived: true } },
  ]
  for (const overrides of incompatible) expect(supportsWorkspaceShortcuts({ ...ordinary, ...overrides })).toBe(false)
})