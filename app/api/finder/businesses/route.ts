import { z } from 'zod'
import { v5 as uuid } from 'uuid'
import { requireSiteAccess } from '@/lib/auth/api-site-access'
import { userCanOnSite } from '@/lib/permissions/site-access'
import { checkRateLimit, rateLimitError } from '@/lib/redis/control-plane'
import { decodeRequestBody, readLimitedRequestBody, RequestBodyTooLargeError } from '@/lib/http/read-limited-request-body'
import { businessDetails, placeId, search, searchBusinesses } from './places'
import { validCombination } from '@/app/people/business-filters'

const input = z.discriminatedUnion('action', [search,
  z.object({ action: z.literal('lead'), site_id: z.string().uuid(), placeId,
    organizationName: z.string().trim().min(1).max(160).optional(),
    label: z.string().trim().min(1).max(160).optional() }).strict(),
  z.object({ action: z.literal('details'), site_id: z.string().uuid(), leadId: z.string().uuid() }).strict(),
])

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
    return json({ error: 'Origin not allowed' }, 403)
  }
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return json({ error: 'JSON required' }, 415)
  }
  let data: z.infer<typeof input>
  try {
    data = input.parse(JSON.parse(decodeRequestBody(await readLimitedRequestBody(request, 16_384))))
    if (data.action === 'search' && !validCombination(data)) return json({ error: 'Incompatible search filters' }, 400)
  } catch (error) {
    return json({ error: 'Invalid business request' }, error instanceof RequestBodyTooLargeError ? 413 : 400)
  }
  const siteId = data.site_id
  const access = await requireSiteAccess(request, siteId)
  if (access.error) return access.error
  const { supabase, userId } = access
  if (!await userCanOnSite(supabase, siteId, data.action === 'lead' ? 'insert' : 'select')) {
    return json({ error: 'Not allowed in this workspace' }, 403)
  }

  if (data.action === 'lead') {
    // A stable, site-specific primary key makes retries and concurrent clicks idempotent.
    // The only Google field stored is the reference. Names can come from Finder.
    const id = uuid(`finder:google-places:${data.placeId}`, siteId)
    const { error } = await supabase.from('leads').insert({
      id, site_id: siteId, user_id: userId, assignee_id: userId, origin: 'Finder', status: 'new',
      name: data.organizationName || `${data.label || 'Business'} · ${id.slice(0, 8)}`,
      company: { google_place_id: data.placeId, ...(data.organizationName ? { name: data.organizationName } : {}) },
    })
    if (error && error.code !== '23505') return json({ error: 'Could not create the business lead.' }, 503)
    const visible = await supabase.from('leads').select('id').eq('site_id', siteId).eq('id', id)
      .eq('company->>google_place_id', data.placeId).maybeSingle()
    if (visible.error || !visible.data) return json({ error: 'Could not confirm the business lead.' }, 409)
    return json({ leadId: id })
  }

  const key = process.env.GOOGLE_PLACES_API_KEY?.trim()
  if (!key) return json({ error: 'Google Places is not configured for Finder.' }, 503)
  const limit = await checkRateLimit(`rl:v1:finder:places:${userId}`, { limit: 30, windowSeconds: 60, failureMode: 'closed' })
  if (!limit.allowed) return rateLimitError(limit)
  try {
    if (data.action === 'search') return json(await searchBusinesses(key, data))
    const { data: lead, error } = await supabase.from('leads').select('company').eq('site_id', siteId)
      .eq('id', data.leadId).maybeSingle()
    if (error) return json({ error: 'Could not load the lead.' }, 503)
    const ref = z.object({ google_place_id: placeId }).safeParse(lead?.company)
    if (!ref.success) return json({ error: 'Business reference not found.' }, 404)
    return json(await businessDetails(key, ref.data.google_place_id))
  } catch {
    return json({ error: 'Could not load businesses from Google Maps. Try again.' }, 502)
  }
}