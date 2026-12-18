"use client"

import { useCallback, useLayoutEffect, useRef, useState } from "react"
import Link from "next/link"
import { Button } from "@/app/components/ui/button"
import { useOptionalSite } from "@/app/context/SiteContext"
import { useWorkspaceAccessSnapshot } from "@/app/context/WorkspaceAccessSnapshot"
import { isRealSiteId } from "@/lib/demo-utils"
import { readSharedPreviews, type RecordPreview } from "../lib/record-member-access"

type State = { status: "loading" | "closed" | "unavailable" } | { status: "ready"; rows: RecordPreview[]; first: boolean }

function PreviewPage({ siteId }: { siteId: string }) {
  const [state, setState] = useState<State>({ status: "loading" })
  const request = useRef<AbortController | null>(null)
  const cursor = useRef<string | null>(null)
  const load = useCallback(async (after: string | null) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    cursor.current = after
    setState({ status: "loading" })
    try {
      const rows = await readSharedPreviews(siteId, after, controller.signal)
      if (!controller.signal.aborted) setState({ status: "ready", rows, first: after === null })
    } catch {
      if (!controller.signal.aborted) setState({ status: "unavailable" })
    }
  }, [siteId])
  useLayoutEffect(() => {
    const close = () => { request.current?.abort(); setState({ status: "closed" }) }
    const refresh = () => { if (document.hidden) close(); else void load(cursor.current) }
    refresh()
    document.addEventListener("visibilitychange", refresh)
    window.addEventListener("pagehide", close)
    window.addEventListener("pageshow", refresh)
    window.addEventListener("focus", refresh)
    window.addEventListener("offline", close)
    // An active foreground view has a bounded display lease, not a permanent cache.
    const timer = window.setInterval(refresh, 30_000)
    return () => {
      request.current?.abort(); window.clearInterval(timer)
      document.removeEventListener("visibilitychange", refresh)
      window.removeEventListener("pagehide", close); window.removeEventListener("pageshow", refresh)
      window.removeEventListener("focus", refresh); window.removeEventListener("offline", close)
    }
  }, [load])

  if (state.status === "loading") return <p role="status">Checking shared previews…</p>
  if (state.status !== "ready") return <div role="status">Shared previews unavailable. <Button variant="outline" onClick={() => void load(null)}>Check again</Button></div>
  return <>
    {state.rows.length === 0 && <p role="status">No shared previews on this page.</p>}
    {state.rows.slice(0, 20).map(row => <article key={row.record_id} className="space-y-2 border-b py-4">
      <h2 className="break-words text-lg font-semibold">{row.title ?? "Shared record"}</h2>
      <p className="whitespace-pre-wrap break-words">{row.body ?? "No plain-text description available."}</p>
    </article>)}
    <div className="flex gap-2">
      {!state.first && <Button variant="outline" onClick={() => void load(null)}>First page</Button>}
      {state.rows.length === 21 && <Button variant="outline" onClick={() => void load(state.rows[19].record_id)}>Next page</Button>}
    </div>
  </>
}

export default function SharedRecordsPage() {
  const site = useOptionalSite()
  const scope = useWorkspaceAccessSnapshot()
  const siteId = scope?.siteId
  const allowed = !!(siteId && isRealSiteId(siteId) && site?.currentSite?.id === siteId && !site.isLoading &&
    !site.error && !site.workspaceAccessLost && scope.actor && scope.read?.status === "ready" && scope.read.role &&
    !scope.read.locationRestricted && !scope.read.blockedScreens.includes("records"))
  return <main className="mx-auto w-full max-w-3xl space-y-4 p-6">
    <Link href="/records">Back to Records</Link>
    <h1 className="text-2xl font-semibold">Shared with me</h1>
    <p>Text previews only. Attachments, linked resources, fields and canvas are not included.</p>
    {allowed && siteId ? <PreviewPage key={`${scope.actor}:${siteId}`} siteId={siteId} /> : <p role="status">Shared previews unavailable.</p>}
  </main>
}