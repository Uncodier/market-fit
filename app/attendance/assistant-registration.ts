import 'server-only'
import { attendanceAssistantTools } from './assistant-tools'

export function registrationCandidates(surface: 'instance' | 'gear') {
  return surface === 'instance' || surface === 'gear' ? attendanceAssistantTools : []
}
