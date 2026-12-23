"use client"

import { usePreviewHandoff } from '@/app/workspace-preview/preview-handoff'
import { TopBarListState } from "@/app/components/navigation/topbar-primary-actions"
import { useState, useEffect, useMemo } from "react"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { useSearchParams } from "next/navigation"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu"
import { ListOrdered, Check, ChevronDown, Globe, LayoutGrid, CheckCircle2, PenSquare } from "@/app/components/ui/icons"
import { LoadingSkeleton } from "@/app/components/ui/loading-skeleton"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { MobileFiltersDrawer } from "@/app/components/ui/mobile-filters-drawer"
import { cn } from "@/lib/utils"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/app/components/ui/dialog"
import { getSegments, updateSegmentUrl, updateSegmentStatus } from "./actions"
import useSWR from "swr"
import { useSite } from "@/app/context/SiteContext"
import { Segment } from "@/app/types/segments"
import { SearchInput } from "@/app/components/ui/search-input"
import { useRouter } from "next/navigation"
import { navigateToSegment } from "@/lib/navigation/navigation-helpers"
import { useLocalization } from "@/app/context/LocalizationContext"
import { SegmentsTable, SegmentsTableSkeleton } from "./components/SegmentsTable"

export default function SegmentsPage() {
  const searchParams = useSearchParams()
  const urlSort = searchParams ? searchParams.get('sort') : null
  const defaultSort = urlSort === 'updated_at' ? 'updated_at' : (urlSort === 'created_at' || urlSort === 'newest' ? 'newest' : (urlSort === 'oldest' ? 'oldest' : 'newest'))
  const [sortBy, setSortBy] = useState(defaultSort)

  const { t } = useLocalization()
  const { currentSite } = useSite()
  const router = useRouter()
  const [searchTerm, setSearchTerm] = useState("")
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "draft">("all")
  const [activeSegments, setActiveSegments] = useState<Record<string, boolean>>({})
  const [isUrlModalOpen, setIsUrlModalOpen] = useState(false)
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null)
  const [urlInput, setUrlInput] = useState("")
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [copiedUrlId, setCopiedUrlId] = useState<string | null>(null)

  const { data: segmentsData, isLoading, error, mutate: mutateSegments } = useSWR(
    currentSite?.id ? ["segments", currentSite.id] : null,
    async ([, siteId]) => {
      const result = await getSegments(siteId)
      if (result.error) throw new Error(result.error)
      return (result.segments || []) as Segment[]
    },
    {
      onSuccess: (data) => {
        setActiveSegments((prev) => {
          const next = { ...prev }
          data.forEach((segment) => {
            if (next[segment.id] === undefined) next[segment.id] = segment.is_active
          })
          return next
        })
      },
    }
  )

  const segments = segmentsData || []

  useEffect(() => {
    const event = new CustomEvent("breadcrumb:update", {
      detail: { title: t("layout.sidebar.segments") || "Segments" },
    })
    window.dispatchEvent(event)
  }, [t])

  const filteredSegments = useMemo(() => {
    const query = searchTerm.trim().toLowerCase()
    return segments.filter((segment) => {
      const isActive = activeSegments[segment.id] ?? segment.is_active
      if (statusFilter === "active" && !isActive) return false
      if (statusFilter === "draft" && isActive) return false
      if (!query) return true
      const haystack = [
        segment.name,
        segment.description,
        segment.audience,
        segment.icp?.role,
        segment.icp?.industry,
        segment.icp?.location,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
      return haystack.includes(query)
    }).sort((a, b) => {
      const dateA = new Date(a.created_at || 0).getTime();
      const dateB = new Date(b.created_at || 0).getTime();
      const updateA = new Date(a.updated_at || a.created_at || 0).getTime();
      const updateB = new Date(b.updated_at || b.created_at || 0).getTime();
      if (sortBy === 'newest') return dateB - dateA;
      if (sortBy === 'oldest') return dateA - dateB;
      if (sortBy === 'updated_at') return updateB - updateA;
      return 0;
    })
  }, [segments, searchTerm, statusFilter, activeSegments, sortBy])

  const toggleSegmentStatus = async (id: string) => {
    const previous = activeSegments[id]
    const next = !previous
    setActiveSegments((current) => ({ ...current, [id]: next }))
    const result = await updateSegmentStatus({ segmentId: id, isActive: next })
    if (result.error) {
      console.error("Error updating segment status:", result.error)
      setActiveSegments((current) => ({ ...current, [id]: previous }))
    }
  }

  const copySegmentUrl = async (segmentId: string) => {
    const segment = segments.find((item) => item.id === segmentId)
    if (!segment?.url) return
    try {
      await navigator.clipboard.writeText(segment.url)
      setCopiedUrlId(segmentId)
      setTimeout(() => setCopiedUrlId(null), 2000)
    } catch (err) {
      console.error("Error copying segment URL:", err)
    }
  }

  const handleConfigureUrl = (segmentId: string) => {
    const segment = segments.find((item) => item.id === segmentId)
    setSelectedSegmentId(segmentId)
    setUrlInput(segment?.url || "")
    setSaveError(null)
    setIsUrlModalOpen(true)
  }

  const handleSaveUrl = async () => {
    if (!selectedSegmentId) return
    try {
      setIsSaving(true)
      setSaveError(null)
      const result = await updateSegmentUrl({ segmentId: selectedSegmentId, url: urlInput })
      if (result.error) {
        setSaveError(result.error)
        return
      }
      mutateSegments((current) => {
        if (!current) return current
        return current.map((segment) =>
          segment.id === selectedSegmentId ? { ...segment, url: urlInput } : segment
        )
      }, { revalidate: false })
      setIsUrlModalOpen(false)
      setSelectedSegmentId(null)
      setUrlInput("")
    } catch (err) {
      console.error("Error saving segment URL:", err)
      setSaveError(t("segments.dialog.saveError") || "Could not save the segment URL")
    } finally {
      setIsSaving(false)
    }
  }

  const previewContent = usePreviewHandoff('segments', isLoading &&
    !error && !searchTerm && statusFilter === 'all' && sortBy === defaultSort)
  if (previewContent) return previewContent

  return (
    <div className="flex-1 min-w-0 w-full p-0 min-h-[calc(100dvh-var(--topbar-height,64px))] flex flex-col">
      <TopBarListState empty={currentSite?.id && segmentsData && !isLoading && !error ? segmentsData.length === 0 : undefined} />
      <Tabs value={statusFilter} onValueChange={(value) => setStatusFilter(value as typeof statusFilter)} className="flex-1 flex flex-col w-full h-full min-h-0">
        <StickyHeader>
          <div className="w-full pt-0">
            <div className="flex flex-wrap items-center gap-4">
              <TabsList className="h-auto md:h-8 p-0 md:p-0.5 bg-transparent md:bg-muted/30 rounded-none md:rounded-full flex flex-wrap md:flex-nowrap md:flex-row w-full md:w-auto md:max-w-full overflow-y-visible md:overflow-x-auto justify-start items-center gap-2 md:gap-0">
                <TabsTrigger value="all" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t("segments.tabs.all") || "All Segments"}>
                  <LayoutGrid size={13} className="shrink-0 md:!hidden" />
                  <span className="tab-label">{t("segments.tabs.all") || "All Segments"}</span>
                </TabsTrigger>
                <TabsTrigger value="active" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t("segments.tabs.active") || "Active"}>
                  <CheckCircle2 size={13} className="shrink-0 md:!hidden" />
                  <span className="tab-label">{t("segments.tabs.active") || "Active"}</span>
                </TabsTrigger>
                <TabsTrigger value="draft" className="w-auto justify-center rounded-full text-sm md:text-xs py-1.5 px-3 md:py-1 md:px-3 text-foreground/80 md:text-foreground border border-border/50 md:border-transparent data-[state=active]:bg-foreground data-[state=active]:text-background md:data-[state=active]:bg-background md:data-[state=active]:text-foreground data-[state=active]:shadow-sm md:data-[state=active]:border-transparent whitespace-nowrap flex items-center gap-1.5" title={t("segments.tabs.draft") || "Draft"}>
                  <PenSquare size={13} className="shrink-0 md:!hidden" />
                  <span className="tab-label">{t("segments.tabs.draft") || "Draft"}</span>
                </TabsTrigger>
              </TabsList>
              <div className="ml-auto flex max-w-full items-center justify-end gap-2">
                <SearchInput
                  data-command-k-input
                  placeholder={t("segments.searchPlaceholder") || "Search segments..."}
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  className="w-full h-10 md:h-9"
                  containerClassName="w-44 sm:w-64 max-w-full"
                />
                <SortDropdown sortBy={sortBy} setSortBy={setSortBy} />
              </div>
            </div>
          </div>
        </StickyHeader>

        <div className="p-8 bg-muted/30 flex-1">
          {!currentSite || isLoading ? (
            <SegmentsTableSkeleton />
          ) : error ? (
            <div className="text-center space-y-3 py-12">
              <p className="text-sm text-red-500">{t("segments.table.loadError") || "Could not load segments."}</p>
              <p className="text-xs text-muted-foreground">
                {currentSite ? currentSite.name : (t("segments.table.noSite") || "No site selected")}
              </p>
            </div>
          ) : (
            <SegmentsTable
              segments={filteredSegments}
              activeById={activeSegments}
              hasUnfilteredSegments={Boolean(segmentsData?.length)}
              onSegmentClick={(segment) => navigateToSegment({ segmentId: segment.id, segmentName: segment.name, router, origin: { siteId: currentSite?.id, rows: filteredSegments } })}
              onToggleStatus={toggleSegmentStatus}
              onCopyUrl={copySegmentUrl}
              onConfigureUrl={handleConfigureUrl}
              copiedUrlId={copiedUrlId} />
          )}
        </div>
      </Tabs>

      <Dialog open={isUrlModalOpen} onOpenChange={setIsUrlModalOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>{t("segments.dialog.configureUrl") || "Configure Segment URL"}</DialogTitle>
            <DialogDescription>
              {t("segments.dialog.configureUrlDesc") || "Enter the URL where this segment's content can be previewed."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="relative">
              <Globe className="absolute left-3 top-3.5 h-5 w-5 text-muted-foreground" />
              <Input
                id="url"
                placeholder="https://example.com/segment-preview"
                value={urlInput}
                onChange={(event) => setUrlInput(event.target.value)}
                className="w-full h-12 pl-10"
                disabled={isSaving} />
            </div>
            {saveError ? <p className="text-sm text-red-500">{saveError}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsUrlModalOpen(false)} disabled={isSaving}>
              {t("common.cancel") || "Cancel"}
            </Button>
            <Button onClick={handleSaveUrl} disabled={isSaving}>
              {isSaving ? (
                <>
                  <LoadingSkeleton variant="button" size="sm" />
                  {t("common.saving") || "Saving..."}
                </>
              ) : (
                t("common.save") || "Save URL"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
