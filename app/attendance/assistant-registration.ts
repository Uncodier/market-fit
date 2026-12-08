import 'server-only'
import { attendanceAssistantTools } from './assistant-tools'

/** Server-side opt-in for each registry. This function does not install remote tools. */
export function registrationCandidates(surface: 'instance' | 'gear') {
  const enabled = surface === 'instance' ? process.env.ATTENDANCE_INSTANCE_TOOLS_ENABLED
    : surface === 'gear' ? process.env.ATTENDANCE_GEAR_TOOLS_ENABLED : undefined
  return enabled === 'true' ? attendanceAssistantTools : []
}
