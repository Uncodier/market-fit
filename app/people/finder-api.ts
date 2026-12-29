import { apiClient } from '@/app/services/api-client-service'
import { resolveCompanyFilters } from './company-filters'
import { resolvePersonLocationFilters } from './person-location-filters'
import { hasLookupFilterNames, resolveLookupFilters } from './lookup-filters'
import { normalizeLinkedInFilters } from './linkedin-filters'
import type { FinderScopeCheck } from './use-finder-session-scope'

export interface LookupOption {
  id?: number | string | null
  text: string
}

// Finder is private: every request uses the signed-in user's session, not an API key.
export async function lookupFetcher(type: string, q: string, siteId?: string, timeout?: number): Promise<LookupOption[]> {
  const categoryMap: Record<string, string> = {
    industries: 'industries',
    organizations: 'organizations',
    org_keywords: 'organization_keywords',
    locations: 'locations',
    skills: 'person_skills',
    web_technologies: 'web_technologies'
  }
  const category = categoryMap[type] || type
  const url = `/api/finder/autocomplete/${encodeURIComponent(category)}?q=${encodeURIComponent(q)}&page=1${siteId ? `&site_id=${encodeURIComponent(siteId)}` : ''}`
  const res = await apiClient.get<{ results?: LookupOption[] }>(url, { includeAuth: true, ...(timeout ? { timeout } : {}) })
  if (!res.success) throw new Error(res.error?.message || 'Finder lookup failed')

  const results = Array.isArray(res.data?.results) ? res.data.results : []
  return results
    .map(r => ({ id: r?.id ?? null, text: r?.text }))
    .filter(v => typeof v.text === 'string' && v.text.length > 0)
}

export function searchFinderPage(payload: object, canSend?: FinderScopeCheck) {
  return apiClient.post<{ search_results: Record<string, unknown>[]; total_search_results?: number }>(
    '/api/finder/person_role_search', payload, { includeAuth: true, ...(canSend ? { canSend } : {}) }
  )
}

export async function searchFinderPeople(payload: unknown, canSend?: FinderScopeCheck) {
  payload = normalizeLinkedInFilters(payload)
  if (hasCompanyNames(payload)) {
    payload = await resolveCompanyFilters(payload, (name, siteId) => lookupFetcher('organizations', name, siteId))
  }
  if (hasPersonLocationNames(payload)) {
    payload = await resolvePersonLocationFilters(payload, (name, siteId) => lookupFetcher('locations', name, siteId))
  }
  if (hasLookupFilterNames(payload)) payload = await resolveLookupFilters(payload, lookupFetcher)
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Invalid Finder filters')
  // Keep the Search action pending until both requests settle, even on rejection.
  const options = { includeAuth: true, ...(canSend ? { canSend } : {}) }
  const [search, totals] = await Promise.allSettled([
    searchFinderPage(payload, canSend),
    apiClient.post<{
      total_search_results: number
      total_persons: number
      total_organizations: number
    }>(
      '/api/finder/person_role_search/totals', payload, options
    )
  ])
  if (search.status === 'rejected') throw search.reason
  if (totals.status === 'rejected') throw totals.reason
  return { search: search.value, totals: totals.value, query: payload }
}

export async function createFinderQuery(payload: unknown) {
  payload = normalizeLinkedInFilters(payload)
  if (hasCompanyNames(payload)) {
    payload = await resolveCompanyFilters(payload, (name, siteId) => lookupFetcher('organizations', name, siteId))
  }
  if (hasPersonLocationNames(payload)) {
    payload = await resolvePersonLocationFilters(payload, (name, siteId) => lookupFetcher('locations', name, siteId))
  }
  if (hasLookupFilterNames(payload)) payload = await resolveLookupFilters(payload, lookupFetcher)
  return apiClient.post('/api/finder/person_role_search/createQuery', payload, { includeAuth: true })
}

function hasCompanyNames(payload: unknown) {
  return payload !== null && typeof payload === 'object' &&
    'organization_names' in payload && payload.organization_names !== undefined
}

function hasPersonLocationNames(payload: unknown) {
  return payload !== null && typeof payload === 'object' &&
    'person_location_names' in payload && payload.person_location_names !== undefined
}