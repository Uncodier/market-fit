import {
  isAbortError,
  snapshotPostgrestError,
  type PostgrestErrorSnapshot,
} from "@/lib/supabase/postgrest-error"
import type { Site } from "@/app/context/site-types"
import { retryGetResponse } from "@/lib/http/retry-get-response"
import { assertRetryActive } from '@/lib/http/transient-retry'
import { DEFAULT_READ_RETRIES } from '@/lib/http/interactive-read-policy'
import { siteReadAttempt } from './site-read-attempt'

type SitesClient = {
  rpc?: (
    fn: string,
    args?: Record<string, never>
  ) => Promise<{ data: unknown; error: unknown }>
  _isDemo?: boolean
}

type SiteListRow = Site & { focus_mode?: number }
type SiteListDetail = Pick<Site, "id" | "logo_url" | "tracking" | "resource_urls">

export type FetchAccessibleSitesResult = {
  sites: SiteListRow[]
  detail?: SiteListDetail | null
  error: PostgrestErrorSnapshot | null
  aborted: boolean
  unauthorized: boolean
  forbidden?: boolean
  authoritative?: boolean
  revalidateAfterMs?: number
}

function sitesResult(
  partial: Partial<FetchAccessibleSitesResult> & Pick<FetchAccessibleSitesResult, "sites">
): FetchAccessibleSitesResult {
  return {
    error: null,
    aborted: false,
    unauthorized: false,
    authoritative: true,
    ...partial,
  }
}

function isSiteList(value: unknown): value is SiteListRow[] {
  return Array.isArray(value) && value.every(site => site && typeof site === "object" &&
    typeof site.id === "string" && site.id.length > 0)
}

function invalidSitesResult() {
  return sitesResult({ sites: [], error: snapshotPostgrestError(new Error("Invalid sites response")) })
}

function selectorPayload(payload: unknown) {
  if (!payload || typeof payload !== 'object' || !('sites' in payload) || !isSiteList(payload.sites)) return invalidSitesResult()
  const hint = 'revalidateAfterMs' in payload ? payload.revalidateAfterMs : 0
  return sitesResult({
    sites: payload.sites,
    authoritative: !('authoritative' in payload) || payload.authoritative !== false,
    revalidateAfterMs: typeof hint === 'number' && Number.isFinite(hint) ? Math.max(0, Math.min(60_000, hint)) : 0,
    detail: 'detail' in payload ? payload.detail as SiteListDetail | undefined : undefined,
  })
}

export async function fetchAccessibleSitesClient(
  client: SitesClient,
  { signal, fresh = false, hasLocalSession = false }: {
    signal?: AbortSignal; fresh?: boolean; hasLocalSession?: boolean
  } = {},
): Promise<FetchAccessibleSitesResult> {
  if (client?._isDemo) {
    if (typeof client.rpc !== "function") {
      return sitesResult({
        sites: [],
        error: snapshotPostgrestError(new Error("Demo client cannot load sites")),
      })
    }

    const { data, error } = await client.rpc("get_my_accessible_sites")
    if (error) {
      return sitesResult({
        sites: isSiteList(data) ? data : [],
        error: snapshotPostgrestError(error),
        aborted: isAbortError(error),
      })
    }
    return isSiteList(data) ? sitesResult({ sites: data }) : invalidSitesResult()
  }

  try {
    const url = `/api/sites?view=selector${fresh ? "&fresh=1" : ""}`
    let payload: unknown
    const response = await retryGetResponse(() => siteReadAttempt(signal, async attempt => {
      const res = await fetch(url, { credentials: 'include', signal: attempt })
      if (res.ok) {
        assertRetryActive(attempt)
        payload = await res.json().catch(error => {
          if (!(error instanceof SyntaxError)) throw error
          return null
        })
        assertRetryActive(attempt)
      } else {
        // Decide denial/recovery from headers, not an optional diagnostic body.
        void res.body?.cancel().catch(() => {})
      }
      return res
    }), { signal, maxRetries: DEFAULT_READ_RETRIES, maxUnauthorizedRetries: hasLocalSession ? 1 : 0 })
    if (signal?.aborted) return sitesResult({ sites: [], aborted: true })
    if (!response.ok) {
      return sitesResult({
        sites: [],
        error: snapshotPostgrestError(new Error(response.status === 401 ? 'Not authenticated' :
          response.status === 403 ? 'Workspace access is not permitted (403)' : `Failed to load sites (${response.status})`)),
        unauthorized: response.status === 401,
        ...(response.status === 403 ? { forbidden: true } : {}),
      })
    }
    return selectorPayload(payload)
  } catch (error) {
    return sitesResult({
      sites: [],
      error: snapshotPostgrestError(error),
      aborted: signal?.aborted || isAbortError(error),
    })
  }
}
