"use client"

import { use, useEffect, useState } from "react"
import dynamic from "next/dynamic"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { useSite } from "@/app/context/SiteContext"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { Tabs, TabsContent } from "@/app/components/ui/tabs"
import { ResponsiveTabsList } from "@/app/components/ui/responsive-tabs-list"
import { Skeleton } from "@/app/components/ui/skeleton"
import { getSegmentById, updateSegmentStatus } from "../actions"
import { ErrorState } from "./components/ErrorState"
import { SegmentStatusWidget } from "./components/SegmentStatusWidget"
import { SegmentIdentityHeader } from "./components/SegmentIdentity"
import { SegmentAboutPanel } from "./components/SegmentAboutPanel"
import type { NewAdPlatformType } from "./components/analysisComponents/types"
import type { Segment } from "./types"

export type { Segment, AdPlatform } from "./types"

const tabs = [
  { value: "analysis", label: "Analysis" },
  { value: "icp", label: "ICP Profiles" },
]

const loading = () => <Skeleton className="h-64 w-full" />
const AnalysisTab = dynamic(() => import("./components/SegmentAnalysisTab"), { ssr: false, loading })
const ICPTab = dynamic(() => import("./components/SegmentICPTab"), { ssr: false, loading })

export default function SegmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { currentSite } = useSite()
  if (!currentSite?.id) return <SegmentSkeleton />
  return <SegmentDetail key={`${currentSite.id}:${id}`} id={id} />
}

function SegmentSkeleton() {
  return (
    <div className="flex-1">
      <StickyHeader><Skeleton className="h-9 w-64" /></StickyHeader>
      <div className="px-4 lg:px-8 py-5 space-y-5">
        <Skeleton className="h-14 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    </div>
  )
}

function SegmentDetail({ id }: { id: string }) {
  const router = useRouter()
  const [segment, setSegment] = useState<Segment | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [changingStatus, setChangingStatus] = useState(false)
  const [activeTab, setActiveTab] = useState("analysis")
  const [platform, setPlatform] = useState<NewAdPlatformType>("googleAds")
  const [section, setSection] = useState("")

  useEffect(() => {
    let cancelled = false
    getSegmentById(id).then(({ segment: data, error }) => {
      if (cancelled) return
      if (error || !data) setError(error || "Segment not found")
      else setSegment({ ...data, icp: data.icp ?? {}, estimated_value: data.estimated_value ?? null })
    }).catch(() => {
      if (!cancelled) setError("Error loading segment details")
    })
    return () => { cancelled = true }
  }, [id])

  const name = segment?.name
  useEffect(() => {
    if (!name) return
    function updateBreadcrumb(title: string, path: string) {
      window.dispatchEvent(new CustomEvent("breadcrumb:update", { detail: { title, path, section: "segments" } }))
    }
    document.title = `${name} | Segments`
    const timer = setTimeout(() => updateBreadcrumb(name, `/segments/${id}`), 0)
    return () => {
      clearTimeout(timer)
      document.title = "Segments | Market Fit"
      updateBreadcrumb("Segments", "/segments")
    }
  }, [id, name])

  async function toggleStatus() {
    if (!segment || changingStatus) return
    const isActive = !segment.is_active
    setChangingStatus(true)
    try {
      const result = await updateSegmentStatus({ segmentId: id, isActive })
      if (result.error) throw new Error(result.error)
      setSegment(prev => prev && { ...prev, is_active: isActive })
    } catch {
      toast.error("Could not update segment status")
    } finally {
      setChangingStatus(false)
    }
  }

  if (error) return <ErrorState error={error} onBack={() => router.push("/segments")} />
  if (!segment) return <SegmentSkeleton />

  return (
    <div className="flex-1 min-w-0 p-0">
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <StickyHeader>
          <div className="flex items-center justify-between w-full min-w-0 gap-4">
            <ResponsiveTabsList tabs={tabs} activeTab={activeTab} onTabChange={setActiveTab} className="w-auto flex-1 max-w-full" />
            <div className="flex items-center overflow-x-auto shrink-0" aria-busy={changingStatus}>
              <SegmentStatusWidget isActive={segment.is_active} onStatusChange={toggleStatus} />
            </div>
          </div>
        </StickyHeader>
        <div className="px-4 lg:px-8 py-5">
          <SegmentIdentityHeader segment={segment} onRename={name => setSegment(prev => prev && { ...prev, name })} />
          <div className="mt-5 flex flex-col lg:flex-row border-t border-border/50">
            <div className="w-full min-w-0 lg:flex-1 pt-5 lg:pr-8">
              <TabsContent value="analysis" className="mt-0 pt-0">
                <AnalysisTab segment={segment} selectedAdPlatform={platform} onPlatformChange={setPlatform} />
              </TabsContent>
              <TabsContent value="icp" className="mt-0 pt-0">
                <ICPTab segment={segment} activeSection={section} onSectionChange={setSection} />
              </TabsContent>
            </div>
            <aside className="w-full lg:w-[340px] xl:w-[380px] shrink-0 pt-5 lg:pl-8 lg:border-l border-border/50">
              <div className="lg:sticky lg:top-[calc(var(--topbar-height)+var(--workspace-header-height)+16px)] lg:max-h-[calc(100vh-var(--topbar-height)-var(--workspace-header-height)-25px)] lg:overflow-y-auto">
                <SegmentAboutPanel
                  segment={segment}
                  onUpdate={changes => setSegment(prev => prev && { ...prev, ...changes })}
                />
              </div>
            </aside>
          </div>
        </div>
      </Tabs>
    </div>
  )
}