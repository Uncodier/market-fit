import { employerDomain, type Business } from './business'
import { organizationId } from './company-filters'
import { lookupFetcher, searchFinderPage } from './finder-api'
import { finderRows, startFinderSearch } from './use-finder-search'
import { DEFAULT_PAGE_SIZE } from './finder-request-types'
import type { FinderScopeCheck } from './use-finder-session-scope'
import type { FinderRow } from './use-people-result-groups'

type Filter = { organization_domains: string[] } | { organizations: number[] }
type Group = { filter: Filter; total: number }
export type Employees = { rows: Record<string, unknown>[]; pages: number; page: number; groups: Group[]; skipped: string[] }

// Organization autocomplete may return either a bare name or "Name - domain".
export async function lookupEmployer(business: Business, site: string, canSend: FinderScopeCheck) {
  const domain = employerDomain(business.website)
  const title = business.name.trim()
  for (const term of new Set([domain, title])) {
    if (!term || term.length > 200) continue
    if (!canSend()) return
    const options = await lookupFetcher('organizations', term, site, 4000)
    const matches = new Map<number, { id: number; name: string; domain?: string }>()
    for (const option of options) {
      const id = organizationId(option.id)
      if (!id) continue
      const parts = /^(.+) - ([a-z0-9.-]+\.[a-z]{2,})$/i.exec(option.text.trim())
      const name = (parts?.[1] || option.text).trim()
      const suggested = parts ? employerDomain(`https://${parts[2]}`) : undefined
      const sameName = name.toLowerCase() === title.toLowerCase()
      if (!name || (domain && parts ? suggested !== domain : !sameName)) continue
      // Only keep a domain supplied by the independent organization directory.
      matches.set(id, { id, name, domain: suggested })
    }
    if (matches.size > 1) return
    if (matches.size === 1) return matches.values().next().value
  }
}

async function employerFilters(places: Business[], site: string, canSend: FinderScopeCheck) {
  const domains = new Set<string>()
  const ids = new Set<number>()
  const skipped: string[] = []
  for (const place of places) {
    if (!canSend()) return
    const domain = employerDomain(place.website)
    if (domain) domains.add(domain)
    else {
      const employer = await lookupEmployer(place, site, canSend)
      if (employer) ids.add(employer.id)
      else skipped.push(place.name)
    }
  }
  // Keep the two filter types separate: combining them may require both to match.
  const groups: Group[] = []
  if (domains.size) groups.push({ filter: { organization_domains: [...domains] }, total: 0 })
  if (ids.size) groups.push({ filter: { organizations: [...ids] }, total: 0 })
  return { groups, skipped }
}

export async function findEmployees(places: Business[], site: string, canSend: FinderScopeCheck,
  page: number, previous?: Employees): Promise<Employees | undefined> {
  const resolved = previous ?? await employerFilters(places, site, canSend)
  if (!resolved?.groups.length || !canSend()) return
  const groups: Group[] = []
  const rows: Employees['rows'] = []
  for (const group of resolved.groups) {
    if (!canSend()) return
    if (previous && page > Math.ceil(group.total / DEFAULT_PAGE_SIZE)) {
      groups.push(group)
      continue
    }
    const payload = { ...group.filter, site_id: site, role_is_current: true, page: page - 1 }
    const matches = previous
      ? { rows: finderRows(await searchFinderPage(payload, canSend)), records: group.total }
      : await startFinderSearch(payload, canSend)
    groups.push({ filter: group.filter, total: matches.records })
    rows.push(...currentEmployees(matches.rows, group.filter))
  }
  const pages = Math.ceil(Math.max(...groups.map(group => group.total)) / DEFAULT_PAGE_SIZE)
  return { rows, page, pages, groups, skipped: resolved.skipped }
}

function currentEmployees(rows: Employees['rows'], filter: Filter) {
  return rows.filter((row: FinderRow) => {
    // Role IDs are not provider person IDs. Never submit one to a saved list.
    const id = row.person?.id || row.person_id
    if (!(typeof id === 'string' && id.trim() || typeof id === 'number' && id > 0)) return false
    if (row.is_current === false || row.role_is_current === false || row.role?.is_current === false ||
      row.end_date || row.role?.position_end_date || row.position_end_date || row.role_position_end_date) return false
    const company = row.organization ?? row.company
    if ('organizations' in filter) {
      const companyId = company?.id ?? row.organization_id
      return companyId == null || filter.organizations.includes(Number(companyId))
    }
    const domain = employerDomain(company?.domain ? `https://${company.domain}` : company?.website)
    return !domain || filter.organization_domains.includes(domain)
  })
}