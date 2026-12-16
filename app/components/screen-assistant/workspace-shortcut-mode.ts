import type { SkillSelection } from '../simple-messages-view/components/SkillSelector'

/** A skill can guide Canvas tool use. Linking an interactive instance to a
 * requirement also doesn't make its human Ask a background requirement run. */
export function supportsCanvasAsk(model: {
  selectedActivity: string; connectorSelection: { selectedId?: string | null }; connector?: unknown
  activeRobotInstance?: { is_archived?: boolean } | null
}) {
  return model.selectedActivity === 'ask' && model.connectorSelection.selectedId === undefined &&
    !model.connector && !model.activeRobotInstance?.is_archived
}

/** These presets describe ordinary Ask, not a connector-only, skill-directed or requirement conversation. */
export function supportsWorkspaceShortcuts(model: {
  selectedActivity: string
  skillSelection: SkillSelection
  connectorSelection: { selectedId?: string | null }
  connector?: unknown
  activeRobotInstance?: { requirement_id?: string | null; is_archived?: boolean } | null
}) {
  return model.selectedActivity === 'ask' && model.connectorSelection.selectedId === undefined && !model.connector &&
    model.skillSelection.skill_mode === 'auto' && model.skillSelection.skill_slugs.length === 0 &&
    !model.activeRobotInstance?.requirement_id && !model.activeRobotInstance?.is_archived
}