import { z } from 'zod'
import { filters, postalCode, validCombination } from '@/app/people/business-filters'
import { upstreamRetryHeaders } from '@/lib/http/upstream-retry-after'
import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { userCanOnSite } from '@/lib/permissions/site-access'
import { decodeRequestBody, readLimitedRequestBody, RequestBodyTooLargeError } from '@/lib/http/read-limited-request-body'

const uuid = z.string().uuid()
const businessRequest = z.discriminatedUnion('action', [
  filters.extend({ action: z.literal('search'), site_id: uuid, postalCode: postalCode.optional(),
    pageToken: z.string().min(1).max(4096).optional() }),
  z.object({ action: z.literal('lead'), site_id: uuid, placeId: z.string().regex(/^[a-zA-Z0-9_-]{1,512}$/),
    organizationId: z.number().int().positive().safe().optional(),
    organizationDomain: z.string().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/).optional(),
    organizationName: z.string().trim().min(1).max(160).optional(), label: z.string().trim().min(1).max(160).optional() }).strict(),
  z.object({ action: z.literal('details'), site_id: uuid, leadId: uuid }).strict(),
])
const allowedCategories = new Set([
  'industries', 'organizations', 'organization_keywords', 'locations', 'person_skills', 'web_technologies',
])
const MAX_BODY_BYTES = 128_000
const MAX_RESPONSE_BYTES = 5_000_000

// Both role-search routes forward the provider's HTTP status. Only their
// service-error envelope identifies a provider rejection, not a site denial.
function isProviderFailure(body: Uint8Array, status: number) {
  try {
    const failure = JSON.parse(decodeRequestBody(body))
    return failure?.error === 'Search service temporarily unavailable' && failure.debug?.upstream?.status === status
  } catch {
    return false
  }
}

function error(message: string, status: number, retryHeaders: Record<string, string> = {}) {
  return Response.json({ success: false, error: { message } }, {
    status,
    headers: { 'Cache-Control': 'no-store, private', ...retryHeaders },
  })
}

function backendUrl(request: Request): URL | null {
  const configured = (process.env.API_SERVER_URL || process.env.NEXT_PUBLIC_API_SERVER_URL || '').trim()
  const base = /^https?:\/\//i.test(configured) ? configured
    : `${/^(localhost|127\.0\.0\.1)(:|$)/i.test(configured) ? 'http' : 'https'}://${configured}`
  try {
    const url = new URL(base)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (!configured || url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && local && process.env.NODE_ENV !== 'production')) ||
      url.origin === new URL(request.url).origin) return null
    return url
  } catch {
    return null
  }
}

function singleParam(params: URLSearchParams, name: string): string | null {
  const values = params.getAll(name)
  return values.length === 1 ? values[0] : null
}

export async function proxyFinderRequest(request: Request, path: string[]): Promise<Response> {
  const route = path.join('/')
  const isAutocomplete = path.length === 2 && path[0] === 'autocomplete' && allowedCategories.has(path[1])
  const isListCreate = route === 'lists'
  const isBusiness = route === 'businesses'
  const isListAppend = path.length === 3 && path[0] === 'lists' && path[2] === 'people'
  const validMethod = (route === 'icp' && ['GET', 'DELETE'].includes(request.method)) ||
    (isAutocomplete && request.method === 'GET') ||
    ((isBusiness || isListCreate || isListAppend || ['person_role_search', 'person_role_search/totals', 'person_role_search/createQuery'].includes(route)) && request.method === 'POST')
  if (!validMethod) return error('Finder endpoint not found', 404)
  if (isListAppend && !uuid.safeParse(path[1]).success) return error('Invalid saved list ID', 400)

  const url = new URL(request.url)
  const origin = request.headers.get('origin')
  if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
    return error('Origin not allowed', 403)
  }

  let siteId: string | null = null
  let businessOperation: 'insert' | 'select' | undefined
  let body: Uint8Array | undefined
  const query = new URLSearchParams()
  if (request.method === 'POST') {
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
      return error('JSON content type required', 415)
    }
    try {
      body = await readLimitedRequestBody(request, isBusiness ? 16_384 : MAX_BODY_BYTES)
      const input: unknown = JSON.parse(decodeRequestBody(body))
      if (!input || typeof input !== 'object' || Array.isArray(input)) return error('Invalid Finder request', 400)
      siteId = (input as Record<string, unknown>).site_id as string
      if (isBusiness) {
        const parsed = businessRequest.safeParse(input)
        if (!parsed.success || (parsed.data.action === 'search' && !validCombination(parsed.data))) {
          return error('Invalid business request', 400)
        }
        businessOperation = parsed.data.action === 'lead' ? 'insert' : 'select'
      }
      if (isListCreate || isListAppend) {
        const schema = z.object({ site_id: uuid, request_id: uuid,
          person_ids: z.array(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/)).min(1).max(100),
          ...(isListCreate ? { name: z.string().trim().min(1).max(200) } : {}),
        }).strict()
        if (!schema.safeParse(input).success) return error('Invalid selected people request', 400)
      }
    } catch (cause) {
      return error('Invalid Finder request', cause instanceof RequestBodyTooLargeError ? 413 : 400)
    }
  } else {
    siteId = singleParam(url.searchParams, 'site_id')
    if (route === 'icp') {
      const icpId = singleParam(url.searchParams, 'icp_id')
      if (!uuid.safeParse(icpId).success) return error('Invalid saved list ID', 400)
      query.set('icp_id', icpId!)
    } else {
      const term = singleParam(url.searchParams, 'q')
      const page = singleParam(url.searchParams, 'page')
      if (term === null || term.length > 200 || !page || !/^(0|[1-9]\d{0,3})$/.test(page)) {
        return error('Invalid lookup request', 400)
      }
      query.set('q', term)
      query.set('page', page)
    }
  }
  if (!uuid.safeParse(siteId).success) return error('Invalid site ID', 400)
  query.set('site_id', siteId!)

  const access = await requireSiteAccess(request, siteId!)
  if (access.error) return access.error
  if (businessOperation && !await userCanOnSite(access.supabase, siteId!, businessOperation)) {
    return error('Not allowed in this workspace', 403)
  }
  if (route === 'icp' || isListAppend) {
    const listId = isListAppend ? path[1] : query.get('icp_id')!
    const { data: list, error: listError } = await access.supabase
      .from('icp_mining').select('id').eq('id', listId).eq('site_id', siteId!).maybeSingle()
    if (listError) return error('Could not verify saved list access', 503)
    if (!list) return error('Saved list not found', 404)
    if (request.method === 'DELETE' && !await userCanOnSite(access.supabase, siteId!, 'delete')) {
      return error('You cannot delete this saved list', 403)
    }
  }
  if ((isListCreate || isListAppend) && !await userCanOnSite(access.supabase, siteId!, isListCreate ? 'insert' : 'update')) {
    return error('You cannot modify this list', 403)
  }
  const { data: { session }, error: sessionError } = await access.supabase.auth.getSession()
  if (sessionError || !session?.access_token || session.user?.id !== access.userId) {
    return error('Please sign in again to use Find People.', 401)
  }

  const base = backendUrl(request)
  if (!base) return error('Finder API is not configured', 503)
  const target = new URL(`/api/finder/${route}`, base)
  if (request.method !== 'POST') target.search = query.toString()

  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers: { Authorization: `Bearer ${session.access_token}`, Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: decodeRequestBody(body) } : {}),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    })
    if (upstream.status === 204) {
      return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store, private' } })
    }
    // Keep real statuses on reads: mapping validation failures to 502 would replay them.
    if ((request.method === 'GET' || isBusiness) && !upstream.ok && upstream.status >= 400 && upstream.status <= 599) {
      await upstream.body?.cancel()
      if (isBusiness) {
        const messages: Record<number, string> = {
          400: 'Invalid business request.', 401: 'Sign in again to use Finder.', 402: 'Insufficient credits for Places search.',
          403: 'Not allowed in this workspace.', 404: 'Workspace or business reference not found.',
          409: 'Could not confirm the business lead.', 429: 'Too many requests. Try again later.',
        }
        return error(messages[upstream.status] || 'Business request unavailable. Try again later.', upstream.status, upstreamRetryHeaders(upstream))
      }
      return error(upstream.status === 401 ? 'Please sign in again to use Find People.' :
        upstream.status === 403 ? 'You do not have access to this site.' :
          upstream.status === 404 ? 'Saved list not found.' : 'Finder API request failed', upstream.status, upstreamRetryHeaders(upstream))
    }
    if (!upstream.headers.get('content-type')?.includes('application/json')) {
      await upstream.body?.cancel()
      return error('Finder API returned an invalid response', 502)
    }
    const responseBody = await readLimitedRequestBody(upstream as unknown as Request, MAX_RESPONSE_BYTES)
    if (!upstream.ok) {
      if (route === 'person_role_search' || route === 'person_role_search/totals') {
        if (upstream.status === 429) return error('Too many searches. Try again later.', 429, upstreamRetryHeaders(upstream))
        if (isProviderFailure(responseBody, upstream.status)) {
          return error('The search provider could not complete this request. Try again later.', 502)
        }
        if (upstream.status === 402) return error('Could not charge search credits. Check your workspace balance.', 402)
      }
      const status = [400, 401, 403, 404, 409, 429].includes(upstream.status) ? upstream.status : 502
      return error(status === 401 ? 'Please sign in again to use Find People.' :
        status === 403 ? 'You do not have access to this site.' :
          status === 404 ? 'Saved list not found.' : 'Finder API request failed', status)
    }
    try {
      JSON.parse(decodeRequestBody(responseBody))
    } catch {
      return error('Finder API returned an invalid response', 502)
    }
    return new Response(decodeRequestBody(responseBody), {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' },
    })
  } catch {
    return error('Finder API is unavailable', 502)
  }
}