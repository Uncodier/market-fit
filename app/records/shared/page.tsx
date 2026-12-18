"use client"

import { useCallback, useLayoutEffect, useRef, useState } from "react"
import Link from "next/link"
import { Button } from "@/app/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { useOptionalSite } from "@/app/context/SiteContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import { useWorkspaceAccessSnapshot } from "@/app/context/WorkspaceAccessSnapshot"
import { isRealSiteId } from "@/lib/demo-utils"
import { readSharedPreviews } from "../lib/record-member-access"
import { readSharedCategoryPreviews } from "../lib/category-previews"

type Preview = { id: string; title: string | null; body: string | null }
type State = { status: "loading" | "closed" | "unavailable" } | { status: "ready"; rows: Preview[]; first: boolean }

function PreviewPage({ siteId, kind }: { siteId: string; kind: "documents" | "categories" }) {
  const { t } = useLocalization()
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
      const rows = kind === "categories"
        ? (await readSharedCategoryPreviews(siteId, after, controller.signal)).map(({ category_id: id, title, body }) => ({ id, title, body }))
        : (await readSharedPreviews(siteId, after, controller.signal)).map(({ record_id: id, title, body }) => ({ id, title, body }))
      if (!controller.signal.aborted) setState({ status: "ready", rows, first: after === null })
    } catch {
      if (!controller.signal.aborted) setState({ status: "unavailable" })
    }
  }, [siteId, kind])
  useLayoutEffect(() => {
    const close = () => { request.current?.abort(); setState({ status: "closed" }) }
    const refresh = () => { if (document.hidden || !navigator.onLine) close(); else void load(cursor.current) }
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

  if (state.status === "loading") return <p role="status">{t("records.access.previewLoading")}</p>
  if (state.status !== "ready") return <div role="status">{t("records.access.previewUnavailable")} <Button variant="outline" onClick={() => void load(null)}>{t("records.access.checkAgain")}</Button></div>
  return <>
    {state.rows.length === 0 && <p role="status">{t("records.access.previewEmpty")}</p>}
    {state.rows.slice(0, 20).map(row => <article key={row.id} className="space-y-2 border-b py-4">
      <h2 className="break-words text-lg font-semibold">{row.title ?? t(kind === "categories" ? "records.access.untitledCategory" : "records.access.untitledDocument")}</h2>
      <p className="whitespace-pre-wrap break-words">{row.body ?? t("records.access.noPreviewText")}</p>
    </article>)}
    <div className="flex gap-2">
      {!state.first && <Button variant="outline" onClick={() => void load(null)}>{t("records.access.firstPage")}</Button>}
      {state.rows.length === 21 && <Button variant="outline" onClick={() => void load(state.rows[19].id)}>{t("records.access.nextPage")}</Button>}
    </div>
  </>
}

export default function SharedRecordsPage() {
  const { t } = useLocalization()
  const site = useOptionalSite()
  const scope = useWorkspaceAccessSnapshot()
  const siteId = scope?.siteId
  const allowed = !!(siteId && isRealSiteId(siteId) && site?.currentSite?.id === siteId && !site.isLoading &&
    !site.error && !site.workspaceAccessLost && scope.actor && scope.read?.status === "ready" && scope.read.role &&
    !scope.read.locationRestricted && !scope.read.blockedScreens.includes("records"))
  return <main className="mx-auto w-full max-w-3xl space-y-4 p-6">
    <Link href="/records">{t("records.access.backToRecords")}</Link>
    <h1 className="text-2xl font-semibold">{t("records.access.sharedWithMe") || "Shared with me"}</h1>
    <p>{t("records.access.previewsOnly")}</p>
    {allowed && siteId ? <Tabs key={`${scope.actor}:${siteId}`} defaultValue="documents">
      <TabsList aria-label={t("records.access.sharedWithMe")}>
        <TabsTrigger value="documents">{t("records.access.documents")}</TabsTrigger>
        <TabsTrigger value="categories">{t("records.access.categories")}</TabsTrigger>
      </TabsList>
      <TabsContent value="documents"><PreviewPage kind="documents" siteId={siteId} /></TabsContent>
      <TabsContent value="categories"><PreviewPage kind="categories" siteId={siteId} /></TabsContent>
    </Tabs> : <p role="status">{t("records.access.previewUnavailable")}</p>}
  </main>
}