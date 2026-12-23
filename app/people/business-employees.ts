import { employerDomain, type Business } from './business'
import { organizationId } from './company-filters'
import { lookupFetcher, searchFinderPeople } from './finder-api'
import { finderData } from './use-finder-search'
import { DEFAULT_PAGE_SIZE } from './finder-request-types'
import type { FinderScopeCheck } from './use-finder-session-scope'

type Filter = { organization_domains: string[] } | { organizations: number[] }
type Group = { filter: Filter; total: number }
export type Employees = { rows: Record<string, unknown>[]; pages: number; page: number; groups: Group[]; skipped: string[] }

// Organization autocomplete may return either a bare name or "Name - domain".
export async function lookupEmployer(business: Business, site: string) {
  const domain = employerDomain(business.website)
  const term = domain || business.name.trim()
  if (!term || term.length > 200) return
  const options = await lookupFetcher('organizations', term, site, 4000)
  const matches = new Map<number, string>()
  for (const option of options) {
    const id = organizationId(option.id)
    if (!id) continue
    const parts = /^(.+) - ([a-z0-9.-]+\.[a-z]{2,})$/i.exec(option.text.trim())
    const name = (parts?.[1] || option.text).trim()
    const sameName = name.toLowerCase() === business.name.trim().toLowerCase()
    if (domain && parts ? employerDomain(`https://${parts[2]}`) === domain : sameName) matches.set(id, name)
  }
  if (matches.size !== 1) return
  const [[id, name]] = matches
  return { id, name }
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
      const employer = await lookupEmployer(place, site)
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
    const matches = await searchGroup(group.filter, site, canSend, page)
    groups.push({ filter: group.filter, total: matches.total })
    rows.push(...matches.rows)
  }
  const pages = Math.ceil(Math.max(...groups.map(group => group.total)) / DEFAULT_PAGE_SIZE)
  return { rows, page, pages, groups, skipped: resolved.skipped }
}

async function searchGroup(filter: Filter, site: string, canSend: FinderScopeCheck, page: number) {
  const [results, totals] = await searchFinderPeople({ ...filter, site_id: site, role_is_current: true, page: page - 1 }, canSend)
  const data = finderData(results, 'search')
  const total = finderData(totals, 'totals').total_persons
  if (!Array.isArray(data.search_results) || typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0) {
    throw new Error('Invalid employee results')
  }
  const rows = data.search_results.filter(row => {
    // Role IDs are not provider person IDs. Never submit one to a saved list.
    const id = row?.person?.id || row?.person_id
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
  return { rows, total }
}