import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { searchFinderPage, searchFinderPeople } from "./finder-api"
import type { FinderScopeCheck } from './use-finder-session-scope'
import { DEFAULT_PAGE_SIZE } from './finder-request-types'

type SearchState =
  | { status: 'idle' | 'loading' | 'success'; error: null }
  | { status: 'error'; error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function failureMessage(error: unknown, fallback: string) {
  if (typeof error === 'string' && error) return error
  return isRecord(error) && typeof error.message === 'string' && error.message
    ? error.message
    : fallback
}

function finderData(response: unknown, kind: 'search' | 'totals') {
  const fallback = `Finder ${kind} request failed`
  if (!isRecord(response) || response.success !== true || response.error) {
    throw new Error(failureMessage(isRecord(response) ? response.error : null, fallback))
  }
  const data = response.data
  // HTTP success does not establish provider success, including wrapped errors.
  if (!isRecord(data) || data.success === false || data.error) {
    throw new Error(failureMessage(isRecord(data) ? data.error : null, fallback))
  }
  return data
}

function count(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error('Finder totals returned an invalid count')
  }
  return value
}

export function finderRows(response: unknown): Record<string, unknown>[] {
  const data = finderData(response, 'search')
  if (!Array.isArray(data.search_results) || !data.search_results.every(isRecord)) {
    throw new Error('Finder search returned invalid results')
  }
  return data.search_results
}

export async function startFinderSearch(payload: object, canSend?: FinderScopeCheck) {
  const { search, totals, query } = await searchFinderPeople(payload, canSend)
  const rows = finderRows(search)
  const data = finderData(totals, 'totals')
  // The provider pages roles, but enrichment is priced per distinct person.
  const people = count(data.total_persons)
  const records = count(data.total_search_results ?? search.data?.total_search_results ?? people)
  if (records === 0 && (people > 0 || rows.length > 0)) throw new Error('Finder totals returned an invalid count')
  return { rows, query, people, records }
}

type ActiveSearch = Omit<Awaited<ReturnType<typeof startFinderSearch>>, 'rows'>

export function useFinderSearch({ siteId, onResults }: {
  siteId?: string
  // Updates visible data on success and clears it on failure; status identifies the outcome.
  onResults: (results: Record<string, unknown>[], total: number) => void
}) {
  const [state, setState] = useState<SearchState>({ status: 'idle', error: null })
  const [active, setActive] = useState<ActiveSearch | null>(null)
  const pending = useRef(false)
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const isSearchPending = () => pending.current

  const run = async (request: () => ReturnType<typeof startFinderSearch>) => {
    // State alone cannot guard two invocations before React's next render.
    if (pending.current) return
    pending.current = true
    setState({ status: 'loading', error: null })
    try {
      const { rows, ...snapshot } = await request()
      if (!mounted.current) return
      setActive(snapshot)
      onResults(rows, snapshot.people)
      setState({ status: 'success', error: null })
    } catch (error) {
      if (!mounted.current) return
      const message = error instanceof Error ? error.message : 'Finder request failed'
      setActive(null)
      setState({ status: 'error', error: message })
      toast.error(message)
      // The page advances pagination before fetching; old rows must not appear as the new page.
      onResults([], 0)
    } finally {
      pending.current = false
    }
  }

  const executeSearch = (filters: { site_id?: string }) =>
    run(() => startFinderSearch(siteId ? { ...filters, site_id: siteId } : filters))

  // The workspace remounts on site or identity changes. Never cache a session
  // or an authorization decision alongside this search's resolved filters.
  const loadPage = (page: number, canSend: FinderScopeCheck) => {
    if (!active || !Number.isSafeInteger(page) || page < 1 || page > Math.ceil(active.records / DEFAULT_PAGE_SIZE)) return
    return run(async () => {
      const response = await searchFinderPage({ ...active.query, page: page - 1 }, canSend)
      return { ...active, rows: finderRows(response) }
    })
  }

  return { ...state, loading: state.status === 'loading', executeSearch, isSearchPending, loadPage, totalRecords: active?.records ?? 0 }
}