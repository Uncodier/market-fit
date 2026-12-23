import { useMemo, useRef, useState } from 'react'
import { apiClient } from '@/app/services/api-client-service'
import { useLocalization } from '@/app/context/LocalizationContext'
import type { FinderScopeCheck } from './use-finder-session-scope'
import type { Business, BusinessPage } from './business'
import { useBusinessCopy } from './business-copy'
import { useBusinessLeads } from './use-business-leads'
import { companyDomain, useFinderLeadSummaries } from './use-finder-lead-summaries'
import { findEmployees, type Employees } from './business-employees'
import { buildFilters, defaultDraft, normalizePostal, type BusinessDraft, type BusinessFilters } from './business-filters'

type Cursor = { postalCode?: string; pageToken?: string }
type Page = { cursors: Cursor[]; ids: string[] }
type Result = { businesses: Business[]; filters: BusinessFilters; history: Page[]; next: Cursor[] }

export function useBusinessSearch(siteId: string | undefined, capture: () => FinderScopeCheck,
  resetSelection: () => void, showResults: (show: boolean) => void, active: boolean) {
  const { locale } = useLocalization()
  const copy = useBusinessCopy()
  const [draft, setDraft] = useState(defaultDraft)
  const update = (patch: Partial<BusinessDraft>) => setDraft(previous => ({ ...previous, ...patch }))
  const prepared = useMemo(() => buildFilters(draft, locale), [draft, locale])
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [reviewing, setReviewing] = useState<{ places: Business[]; intent: 'find' | 'list' }>()
  const [employees, setEmployees] = useState<Employees>()
  const targets = useMemo(() => result?.businesses.map(place => ({
    key: place.id, place: place.id, company: place.name, domain: companyDomain(place.website),
  })) ?? [], [result])
  const saves = useBusinessLeads(siteId, capture, result?.filters)
  const summaries = useFinderLeadSummaries(active ? siteId : undefined, targets, saves.saving)
  const leads = new Map(saves.leads)
  for (const [place, summary] of summaries.rows ?? []) {
    const id = summary.business.find(entry => entry.lead)?.lead
    if (id) leads.set(place, id)
  }
  const lead = { ...saves, leads }
  const [selection, setSelection] = useState<string[]>([])
  const selected = result?.businesses.filter(place => selection.includes(place.id)) ?? []
  const saveLeads = async (places: Business[]) => {
    const saved = await lead.save(places)
    if (saved) setSelection(previous => previous.filter(id => !saved.has(id)))
  }
  const pending = useRef(false)

  const closeReview = () => {
    pending.current = false
    lead.reset()
    setLoading(false)
    setReviewing(undefined)
    setEmployees(undefined)
    setError('')
  }
  const leave = () => {
    closeReview()
    setSelection([])
  }
  const clear = () => {
    resetSelection()
    leave()
    setDraft(defaultDraft)
    setResult(undefined)
  }
  const search = async (direction?: 'next' | 'previous') => {
    if (!siteId || pending.current) return
    const filters = direction ? result?.filters : prepared.filters
    const history = direction && result ? [...result.history] : []
    if (direction === 'previous') history.pop()
    const cursors: Cursor[] | undefined = direction === 'next' ? result?.next
      : direction === 'previous' ? history.pop()?.cursors
        : prepared.codes?.length ? prepared.codes.map(postalCode => ({ postalCode })) : [{}]
    if (!filters || !cursors?.length) return
    resetSelection()
    const canSend = capture()
    if (!canSend()) return
    leave()
    pending.current = true
    setLoading(true)
    showResults(true)
    if (!direction) setResult(undefined)
    try {
      // Each postal code owns its own Places token and passes server admission separately.
      const pages = await Promise.all(cursors.map(async cursor => {
        const response = await apiClient.post<BusinessPage>('/api/finder/businesses', {
          action: 'search', site_id: siteId, ...filters, ...cursor,
        }, { includeAuth: true, canSend })
        if (!response.success || !Array.isArray(response.data?.businesses)) throw new Error(response.error?.message || copy.failed)
        return response.data
      }))
      if (!canSend()) return
      const seen = new Set(history.flatMap(page => page.ids))
      const businesses: Business[] = []
      const next: Cursor[] = []
      pages.forEach(({ businesses: rows, nextPageToken }, index) => {
        const { postalCode } = cursors[index]
        if (nextPageToken) next.push({ postalCode, pageToken: nextPageToken })
        for (const row of rows) {
          if (seen.has(row.id)) continue
          if (postalCode && normalizePostal(row.postalCode || '') !== normalizePostal(postalCode)) continue
          seen.add(row.id)
          businesses.push(row)
        }
      })
      history.push({ cursors, ids: businesses.map(row => row.id) })
      setResult({ businesses, filters, history, next })
    } catch (cause) {
      if (canSend()) setError(cause instanceof Error ? cause.message : copy.failed)
    } finally {
      if (canSend()) {
        pending.current = false
        setLoading(false)
      }
    }
  }
  const review = async (target?: typeof reviewing, page = 1) => {
    resetSelection()
    closeReview()
    if (!target?.places.length || !siteId) return
    const canSend = capture()
    if (!canSend()) return
    setReviewing(target)
    setLoading(true)
    try {
      const matches = await findEmployees(target.places, siteId, canSend, page, reviewing === target ? employees : undefined)
      if (canSend()) setEmployees(matches)
    } catch (cause) {
      if (canSend()) setError(cause instanceof Error ? cause.message : copy.failed)
    } finally {
      if (canSend()) setLoading(false)
    }
  }
  return { draft, update, prepared, result, loading, error, search, clear, leave,
    reviewing, employees, review, lead, summaries, saveLeads, selection, setSelection, selected }
}