import 'server-only'
import { z } from 'zod'
import { assistantCorrectionReasons, type AttendanceAssistantTool } from './assistant-tools'
import { uuid, instant, action, version, zone, site, correction as clockCorrection } from './clock-contract'

const empty = z.object({}).strict()
const enrollment = z.object({ displayName: z.string().trim().min(1).max(100) }).strict()
const correctionRequest = site.extend({ locationId: uuid, punchId: uuid.optional(), requestId: uuid,
  proposedAt: instant, action, reason: z.enum(assistantCorrectionReasons) })

// Explicit output projections: never forward a raw row, provider error, sign, or HR free text.
const status = z.object({ enrollmentState: z.enum(['pending', 'active', 'deactivated', 'rejected']) }).nullable()
const scan = z.object({ branchName: z.string(), siteId: uuid, locationId: uuid, nextAction: action.nullable(), eligible: z.boolean(), version })
const receipt = z.object({ id: uuid, locationId: uuid, action, recordedAt: instant, timeZone: zone, status: z.literal('confirmed') })
const correction = z.object({ id: uuid, locationId: uuid, punchId: uuid.nullable(), action, proposedAt: instant,
  status: clockCorrection.shape.status })

// This is navigation, not a portable authorization or proof token. The browser
// must authenticate its own actor, rescan the sign and explicitly confirm there.
function continueOnWeb(purpose: 'enrollment' | 'scan' | 'punch') {
  return { outcome: 'web_required', purpose, path: '/clock', instruction: 'Scan the current branch sign in your browser and sign in to your own account. No punch was recorded by this tool.' }
}

export class AttendanceRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}
function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const parsed = schema.safeParse(input)
  if (!parsed.success) throw new AttendanceRequestError(400, 'Invalid attendance arguments')
  return parsed.data
}

type Client = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> }
export async function invokeAttendanceTool(client: Client, tool: AttendanceAssistantTool, input: unknown,
  sign: string | null, delegated: boolean) {
  async function call<S extends z.ZodTypeAny>(name: string, args: Record<string, unknown>, schema: S): Promise<z.infer<S>> {
    const { data, error } = await client.rpc(name, args)
    if (error) throw new AttendanceRequestError(422, 'Attendance operation unavailable or not authorized. Check your personal clock.')
    const parsed = schema.safeParse(data)
    if (!parsed.success) throw new AttendanceRequestError(502, 'Attendance result could not be verified. Check your personal clock.')
    return parsed.data
  }
  const resolve = () => call('attendance_resolve_scan', { p_token: parse(uuid, sign) }, scan)
  const myStatus = (siteId: string) => call('attendance_my_status', { p_site_id: siteId }, status)
  switch (tool) {
    case 'employee_begin_signup':
      parse(empty, input)
      return continueOnWeb('enrollment')
    case 'employee_complete_signup': {
      const { displayName } = parse(enrollment, input)
      if (!sign || delegated) return continueOnWeb('enrollment')
      const branch = await resolve()
      await call('attendance_request_enrollment', { p_site_id: branch.siteId, p_location_id: branch.locationId,
        p_channel: 'web', p_display_name: displayName }, uuid)
      return { status: await myStatus(branch.siteId) }
    }
    case 'employee_get_my_status':
      return { status: await myStatus(parse(site, input).siteId) }
    case 'attendance_resolve_scan':
    case 'attendance_prepare_punch':
    case 'attendance_confirm_punch': {
      parse(empty, input)
      const purpose = tool === 'attendance_resolve_scan' ? 'scan' : 'punch'
      if (!sign) return continueOnWeb(purpose)
      const branch = await resolve()
      return tool === 'attendance_resolve_scan' ? { branch } : { ...continueOnWeb(purpose), branch }
    }
    case 'attendance_get_my_summary': {
      const { siteId } = parse(site, input)
      if ((await myStatus(siteId))?.enrollmentState !== 'active') throw new AttendanceRequestError(403, 'Active enrollment required')
      const [receipts, corrections] = await Promise.all([
        call('attendance_my_receipts', { p_site: siteId }, receipt.array().max(100)),
        call('attendance_list_corrections', { p_site: siteId, p_scope: 'personal' }, correction.array().max(200)),
      ])
      return { receipts, corrections }
    }
    case 'attendance_request_correction': {
      const v = parse(correctionRequest, input)
      return { correction: await call('attendance_request_correction', { p_site: v.siteId, p_location: v.locationId,
        p_punch: v.punchId ?? null, p_action: v.action, p_proposed: v.proposedAt, p_reason: v.reason, p_request: v.requestId }, correction) }
    }
  }
}
