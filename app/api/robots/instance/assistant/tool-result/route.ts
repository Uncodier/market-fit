import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { checkInstanceParent } from '@/lib/robots/inherited-instance-access.server'
import { configuredApiUrl, isSameOriginApiRequest } from '@/lib/http/api-proxy-security'
import { decodeRequestBody, readLimitedRequestBody } from '@/lib/http/read-limited-request-body'
import { isRobotConnectorId } from '@/lib/navigation/robot-connector-hint'

export const maxDuration = 800
export async function POST(request: Request) {
  const fail = (status: number) => Response.json({ success: false }, { status })
  const url = configuredApiUrl(request, '/api/robots/instance/assistant/tool-result')
  if (!url || !isSameOriginApiRequest(request) || !request.headers.get('origin') || request.headers.has('x-api-key') ||
      request.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
      /(?:^|;\s*)market_fit_demo_site_id=/.test(request.headers.get('cookie') ?? '')) return fail(403)
  let payload
  try { payload = JSON.parse(decodeRequestBody(await readLimitedRequestBody(request, 210000))) }
  catch { return fail(400) }
  if (!isRobotConnectorId(payload?.site_id) || !isRobotConnectorId(payload?.instance_id) ||
      typeof payload.proof !== 'string' || !payload.proof || Object.keys(payload).length !== 3) return fail(400)
  const access = await requireSiteAccess(request, payload.site_id)
  if (access.error) return access.error
  if (!await checkInstanceParent(access.supabase, payload.instance_id, payload.site_id, access.userId)) return fail(403)
  const { data: { session }, error } = await access.supabase.auth.getSession()
  if (error || !session?.access_token || session.user.id !== access.userId) return fail(401)
  try {
    const response = await fetch(url, { method: 'POST', cache: 'no-store', redirect: 'error',
      headers: { authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify(payload), signal: AbortSignal.any([request.signal, AbortSignal.timeout(790000)]) })
    if (!response.ok || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
      await response.body?.cancel()
      return fail(response.ok ? 502 : response.status)
    }
    return new Response(response.body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'private, no-store' } })
  } catch { return fail(502) }
}