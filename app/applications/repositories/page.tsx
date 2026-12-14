"use client"

import { useState, useRef, Suspense, useEffect } from "react"
import { useSearchParams } from "next/navigation"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { RepositoriesSection } from "@/app/components/applications/RepositoriesSection"
import { useLocalization } from "@/app/context/LocalizationContext"
import { SearchInput } from "@/app/components/ui/search-input"
import { ViewSelector } from "@/app/components/view-selector"
import { useMobileView } from "@/app/hooks/use-mobile-view"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"

function RepositoriesPageContent() {
  const { t } = useLocalization()
  const searchParams = useSearchParams()
  const isArtifact = searchParams.get("artifact") === "true"
  const [searchQuery, setSearchQuery] = useState("")
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [viewMode, setViewMode] = useMobileView("table")

  const urlSort = searchParams ? searchParams.get('sort') : null
  const defaultSort = urlSort === 'updated_at' ? 'updated_at' : (urlSort === 'created_at' || urlSort === 'newest' ? 'newest' : (urlSort === 'oldest' ? 'oldest' : 'newest'))
  const [sortBy, setSortBy] = useState(defaultSort)

  useEffect(() => {
    document.title = "Code | Market Fit"
    return () => { document.title = "Market Fit" }
  }, [])

  return (
    <div className={`flex w-full min-w-0 flex-1 flex-col ${isArtifact ? 'h-full min-h-full' : 'workspace-collection'}`}>
      <StickyHeader>
        <div className="w-full pt-0">
          <div className="flex items-center justify-between w-full">
            <div className="flex items-center gap-8">
              <div className="flex items-center gap-2">
                <SearchInput 
                  value={searchQuery}
                  onSearch={setSearchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t("applications.searchRepositories") || "Search repositories..."}
                  ref={searchInputRef}
                  className="bg-background border-border focus:border-muted-foreground/20 focus:ring-muted-foreground/20"
                  alwaysExpanded={false}
                />
              </div>
            </div>
            <div className="ml-auto flex items-center gap-4">
              <SortDropdown sortBy={sortBy} setSortBy={setSortBy} />
                <ViewSelector currentView={viewMode} onViewChange={setViewMode} />
            </div>
          </div>
        </div>
      </StickyHeader>
      <div className="flex flex-1 flex-col bg-muted/30 p-4 md:p-8">
        <div className={viewMode === 'kanban' ? '-mx-4 flex flex-1 flex-col overflow-x-auto md:-mx-8' : 'contents'}>
          <div className={viewMode === 'kanban' ? 'flex min-w-fit flex-1 flex-col px-4 md:px-8' : 'contents'}>
            <RepositoriesSection searchQuery={searchQuery} viewMode={viewMode} />
          </div>
        </div>
      </div>
    </div>
  )
}

export default function RepositoriesPage() {
  return (
    <Suspense fallback={<div className="flex items-center justify-center h-full">Loading...</div>}>
      <RepositoriesPageContent />
    </Suspense>
  )
}
