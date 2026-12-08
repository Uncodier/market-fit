/** Local descriptors only. Neither remote runtime is registered by importing this file. */
const uuid = { type: 'string', format: 'uuid' } as const
export const assistantCorrectionReasons = ['Missed punch', 'Incorrect punch time'] as const
export const attendanceBodyLimit = 8192

function tool<N extends string>(name: N, description: string, properties: Record<string, unknown> = {}, required = Object.keys(properties)) {
  return {
    type: 'function', function: { name, description, parameters: { type: 'object', additionalProperties: false, properties, required } },
    transport: { method: 'POST', path: `/api/attendance/assistant/${name}`, maxBodyBytes: attendanceBodyLimit },
  } as const
}

export const attendanceAssistantTools = [
  tool('attendance_resolve_scan', 'Read the current branch sign from private scan context. Never ask for the sign in chat.'),
  tool('employee_begin_signup', 'Continue identity verification privately on the personal clock. Never collect credentials in chat.'),
  tool('employee_complete_signup', 'Request or resume your enrollment after confirmation. Delegated conversations finish signup on the web.', {
    displayName: { type: 'string', minLength: 1, maxLength: 100 },
  }),
  tool('employee_get_my_status', 'Read your own enrollment status only.', { siteId: uuid }),
  tool('attendance_prepare_punch', 'Check the proposed action at the privately scanned branch. No punch is recorded.'),
  tool('attendance_confirm_punch', 'Continue on the web to scan the branch sign and confirm in person. This tool cannot record a punch.'),
  tool('attendance_get_my_summary', 'Read your recent personal punch receipts and correction statuses, not a payroll calculation.', { siteId: uuid }),
  tool('attendance_request_correction', 'After confirmation, request review of a missed or incorrect punch. Reuse requestId on retry. For confidential details, use the web.', {
    siteId: uuid, locationId: uuid, punchId: uuid, requestId: uuid, proposedAt: { type: 'string', format: 'date-time' },
    action: { type: 'string', enum: ['in', 'out'] }, reason: { type: 'string', enum: assistantCorrectionReasons },
  }, ['siteId', 'locationId', 'requestId', 'proposedAt', 'action', 'reason']),
] as const

export type AttendanceAssistantTool = typeof attendanceAssistantTools[number]['function']['name']
