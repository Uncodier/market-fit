import { attendanceActor, reply } from '../../auth'
import { attendanceAssistantTools, attendanceBodyLimit } from '@/app/attendance/assistant-tools'
import { AttendanceRequestError, invokeAttendanceTool } from '@/app/attendance/assistant-handler'
import { decodeRequestBody, readLimitedRequestBody, RequestBodyTooLargeError } from '@/lib/http/read-limited-request-body'

export async function POST(request: Request, context: { params: Promise<{ tool: string }> }) {
  try {
    const actor = await attendanceActor(request)
    if ('error' in actor && actor.error) return actor.error
    const { tool } = await context.params
    const descriptor = attendanceAssistantTools.find(t => t.function.name === tool)
    if (!descriptor) return reply({ error: 'Unknown attendance tool' }, 404)
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return reply({ error: 'Expected application/json' }, 415)
    }
    const text = decodeRequestBody(await readLimitedRequestBody(request, attendanceBodyLimit))
    let args: unknown
    try { args = JSON.parse(text) } catch { return reply({ error: 'Invalid JSON' }, 400) }
    const result = await invokeAttendanceTool(actor.supabase, descriptor.function.name, args,
      request.headers.get('x-attendance-sign'), request.headers.has('authorization'))
    return reply(result)
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) return reply({ error: 'Request too large' }, 413)
    if (error instanceof AttendanceRequestError) return reply({ error: error.message }, error.status)
    return reply({ error: 'Attendance unavailable. Check your personal clock.' }, 503)
  }
}
