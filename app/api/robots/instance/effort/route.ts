import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { configuredApiUrl, isSameOriginApiRequest } from '@/lib/http/api-proxy-security'
import { readLimitedRequestBody, decodeRequestBody } from '@/lib/http/read-limited-request-body'
import { isReasoningEffort, type ReasoningEffort } from '@/lib/robots/ask-effort'
import { canConfigureAsk } from '@/lib/robots/ask-effort-access.server'

const uuid = z.string().uuid()
const scope = z.object({ site_id: uuid, user_id: uuid, instance_id: uuid.optional() }).strict()
const reply = (status: number, data: object = { error: 'Reasoning effort unavailable' }) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })

// Discovery is advisory. A missing/old API or a routing failure is not proof
// of an incompatible model, and must not hide a confirmed preference.
async function discoverSupport(request: NextRequest, access: Parameters<typeof canConfigureAsk>[0], site: string) {
  const url = configuredApiUrl(request, '/api/robots/instance/assistant/effort')
  if (!url) return undefined
  url.searchParams.set('site_id', site)
  try {
    const { data: { session }, error } = await access.supabase.auth.getSession()
    if (error || !session?.access_token || session.user?.id !== access.userId) return undefined
    const result = await fetch(url, {
      headers: { authorization: `Bearer ${session.access_token}` },
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(4_000),
    })
    if (result.status !== 200) return undefined
    const data = await result.json()
    if (typeof data?.supported !== 'boolean') return undefined
    return { supported: data.supported, ...(typeof data.brain === 'boolean' && { brain: data.brain }) }
  } catch { return undefined }
}

async function preference(request: NextRequest, value?: ReasoningEffort) {
  if (request.cookies.has('market_fit_demo_site_id')) return reply(403)
  const parsed = scope.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.success || (value && !parsed.data.instance_id)) return reply(400)
  const { site_id: site, user_id: actor, instance_id: id } = parsed.data
  const access = await requireSiteAccess(request, site)
  if (access.error) return access.error
  // The caller's actor is a stale-tab guard only. Always filter with the session identity.
  if (actor !== access.userId || !await canConfigureAsk(access, site)) return reply(403)
  if (!id) return reply(200, { reasoning_effort: null, ...await discoverSupport(request, access, site) })

  const db = access.supabase
  const table = db.from('remote_instances')
  const query = value ? table.update({ reasoning_effort: value }).select('reasoning_effort') : table.select('reasoning_effort')
  const { data, error } = await query.eq('site_id', site).eq('user_id', access.userId).eq('id', id)
    .eq('is_archived', false).maybeSingle()
  if (error) return reply(503)
  if (!data) return reply(404)
  if ((value && data.reasoning_effort !== value) ||
      (data.reasoning_effort !== null && !isReasoningEffort(data.reasoning_effort))) return reply(503)
  if (value) return reply(200, { reasoning_effort: value })

  return reply(200, { reasoning_effort: data.reasoning_effort, ...await discoverSupport(request, access, site) })
}

export async function GET(request: NextRequest) {
  return preference(request)
}

export async function PATCH(request: NextRequest) {
  if (!request.headers.get('origin') || !isSameOriginApiRequest(request)) return reply(403)
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply(415)
  let body: unknown
  try {
    body = JSON.parse(decodeRequestBody(await readLimitedRequestBody(request, 256)))
  } catch { return reply(400) }
  if (!body || typeof body !== 'object' || Object.keys(body).length !== 1 ||
      !('reasoning_effort' in body) || !isReasoningEffort(body.reasoning_effort)) return reply(400)
  return preference(request, body.reasoning_effort)
}