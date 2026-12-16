import { supportsCanvasAsk, supportsWorkspaceShortcuts } from '@/app/components/screen-assistant/workspace-shortcut-mode'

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

test('Canvas hints remain revision-bound on human Ask with skills or a linked requirement, never on connectors or media activities', () => {
  const skillAsk: Mode = { ...ordinary, skillSelection: { skill_mode: 'required', skill_slugs: ['makinari-canvas'] }, activeRobotInstance: { requirement_id: 'linked' } }
  expect(supportsCanvasAsk(skillAsk)).toBe(true)
  expect(supportsCanvasAsk({ ...skillAsk, selectedActivity: 'generate-image' })).toBe(false)
  expect(supportsCanvasAsk({ ...skillAsk, connectorSelection: { selectedId: 'account' } })).toBe(false)
  expect(supportsCanvasAsk({ ...skillAsk, connector: { notice: 'Checking account' } })).toBe(false)
})