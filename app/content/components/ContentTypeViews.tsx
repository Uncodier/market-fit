"use client"

import { TabsContent } from "@/app/components/ui/tabs"
import type { ReactNode } from "react"
import { ViewType } from "@/app/components/view-selector"
import { type ContentItem } from "../actions"
import { type ContentAssetWithDetails } from "@/app/assets/actions"
import { ContentKanban } from "./ContentKanban"
import { ContentBoardColumns } from "./ContentBoardColumns"
import { ContentSkeleton } from "./ContentSkeleton"
import type { SaveContentMove } from './content-grouping'
import { ContentTable, ContentTableSkeleton } from "./ContentTable"
import { EmptyState } from "@/app/components/ui/empty-state"
import { Button } from "@/app/components/ui/button"
import { FileText } from "@/app/components/ui/icons"
import { useLocalization } from "@/app/context/LocalizationContext"
import type { ContentPerformanceRow } from "@/app/components/dashboard/social-actions"

export type ContentTypeTab = "all" | "blog_post" | "video" | "social_post" | "ad"

interface ContentTypeViewsProps {
  onGroupMove?: SaveContentMove
  boardReadOnly?: boolean
  trends?: ReactNode
  viewType: ViewType
  typeTab: ContentTypeTab
  isLoading: boolean
  loadFailed: boolean
  onRetry: () => void
  hasContent: boolean
  items: ContentItem[]
  currentPage: number
  itemsPerPage: number
  segments: Array<{ id: string; name: string }>
  campaigns: Array<{ id: string; title: string }>
  isLoadingCampaigns?: boolean
  assetsByContentId: Record<string, ContentAssetWithDetails[]>
  performanceData?: { byContentId: Record<string, ContentPerformanceRow>; byPostId: Record<string, ContentPerformanceRow> }
  onUpdateContentStatus: (contentId: string, newStatus: string) => Promise<void>
  onContentClick: (content: ContentItem, order?: ContentItem[]) => void
  onRatingChange: (contentId: string, rating: number) => void
  onPageChange: (page: number) => void
  onItemsPerPageChange: (value: string) => void
  onPublish: (content: ContentItem) => void
}

export function ContentTypeViews({
  onGroupMove, boardReadOnly, trends,
  viewType,
  typeTab,
  isLoading,
  loadFailed,
  onRetry,
  hasContent,
  items,
  currentPage,
  itemsPerPage,
  segments,
  campaigns,
  isLoadingCampaigns,
  assetsByContentId,
  performanceData,
  onUpdateContentStatus,
  onContentClick,
  onRatingChange,
  onPageChange,
  onItemsPerPageChange,
  onPublish,
}: ContentTypeViewsProps) {
  const { t } = useLocalization()
  const emptyKind = hasContent ? 'filtered' : 'initial'
  const showEmpty = !isLoading && items.length === 0
  const showError = !isLoading && loadFailed && !hasContent
  const panelClass = showEmpty || showError
    ? "m-0 flex min-w-0 flex-1 flex-col gap-4"
    : viewType === "kanban" ? "m-0 w-full min-w-0 shrink-0" : "space-y-4"

  const listProps = { contentItems: items, segments, campaigns, onContentClick, onRatingChange,
    assetsByContentId, performanceData, outstandPosts: [] }
  return <TabsContent key={typeTab} value={typeTab} className={panelClass}>
    {isLoading ? (
      viewType === "kanban" ? <ContentBoardColumns trends={trends}><ContentSkeleton /></ContentBoardColumns> : <ContentTableSkeleton />
    ) : showError ? (
      <div role="alert" className="space-y-3 p-6 text-sm">
        <p>{t('workspaceEmpty.content.error')}</p>
        <Button variant="outline" size="sm" onClick={onRetry}>{t('common.retry')}</Button>
      </div>
    ) : showEmpty ? (
      <EmptyState variant="fancy" icon={<FileText />} className="flex-1"
        title={t(`workspaceEmpty.content.${emptyKind}.title`)}
        description={t(`workspaceEmpty.content.${emptyKind}.description`)} />
    ) : viewType === "kanban" ? (
      <ContentKanban {...listProps} trends={trends} onUpdateContentStatus={onUpdateContentStatus} onGroupMove={onGroupMove} readOnly={boardReadOnly}
        isLoadingCampaigns={isLoadingCampaigns} onPublish={onPublish} />
    ) : (
      <ContentTable {...listProps} currentPage={currentPage} itemsPerPage={itemsPerPage}
        onPageChange={onPageChange} onItemsPerPageChange={onItemsPerPageChange} />
    )}
    {(showEmpty || showError) && trends}
  </TabsContent>
}
