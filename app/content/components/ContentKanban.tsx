"use client"

import { useMemo, useState, type ReactNode } from "react"
import { GroupableBoard } from "@/app/components/ui/collection-grouping-board"
import { DragDropContext, Droppable, Draggable, DropResult } from "@hello-pangea/dnd"
import type { ContentItem } from "../actions"
import type { ContentListProps } from "./content-list-props"
import { toast } from "sonner"
import { useLocalization } from "@/app/context/LocalizationContext"
import { contentByStatus, isVisibleContent, useContentGroupingFields, type SaveContentMove } from "./content-grouping"
import { ContentCard } from "./ContentCard"
import { ContentBoardColumns } from "./ContentBoardColumns"

export function ContentKanban({ 
  onGroupMove, readOnly, trends,
  contentItems, 
  onUpdateContentStatus, 
  segments, 
  campaigns,
  onContentClick,
  onRatingChange,
  isLoadingCampaigns,
  assetsByContentId = {},
  outstandPosts,
  performanceData,
  onPublish
}: ContentListProps & {
  onGroupMove?: SaveContentMove
  readOnly?: boolean
  trends?: ReactNode
  onUpdateContentStatus: (contentId: string, newStatus: string) => Promise<void>
  isLoadingCampaigns?: boolean
  onPublish?: (content: ContentItem) => void
}) {
  const { t } = useLocalization()
  const fields = useContentGroupingFields(segments, campaigns, readOnly ? undefined : onGroupMove)
  const [edit, setEdit] = useState<{ source: ContentItem[]; rows: ContentItem[] } | null>(null)
  const rows = useMemo(() => (edit?.source === contentItems ? edit.rows : contentItems).filter(isVisibleContent), [edit, contentItems])
  const items = useMemo(() => contentByStatus(rows), [rows])
  const nativeOrder = useMemo(() => Array.from(items.values()).flat(), [items])

  // Handle rating changes within the kanban view
  const handleRatingChange = (contentId: string, rating: number) => {
    setEdit({ source: contentItems, rows: rows.map(item => item.id === contentId ? { ...item, performance_rating: rating } : item) })
    onRatingChange?.(contentId, rating)
  }

  const handleDragEnd = async (result: DropResult) => {
    const { destination, source, draggableId } = result

    // If dropped outside a droppable area
    if (readOnly || !destination || !items.has(destination.droppableId)) return

    // If dropped in the same place
    if (
      destination.droppableId === source.droppableId &&
      destination.index === source.index
    ) return

    // If the status hasn't changed
    if (destination.droppableId === source.droppableId) return

    // Find the content item
    const contentItem = rows.find(item => item.id === draggableId)
    if (!contentItem) return

    const updatedItem = { ...contentItem, status: destination.droppableId }
    setEdit({ source: contentItems, rows: [...rows.filter(item => item.id !== draggableId), updatedItem] })

    try {
      // Update in the database - this will also update the parent state
      if (onGroupMove) await onGroupMove(contentItem, 'status', destination.droppableId)
      else await onUpdateContentStatus(draggableId, destination.droppableId)
      
      // If moved to approved, trigger publish modal
      if (destination.droppableId === 'approved' && onPublish) {
        onPublish(updatedItem)
      }
    } catch (error) {
      // Revert on error
      console.error('Error updating content status:', error)
      toast.error(t('content.toast.statusFailed'))
      
      setEdit(previous => previous?.source === contentItems ? null : previous)
    }
  }

  const renderCard = (item: ContentItem, ordered: ContentItem[]) => (
    <ContentCard content={item} segments={segments} campaigns={campaigns} onClick={content => onContentClick(content, ordered)}
      onRatingChange={handleRatingChange} isLoadingCampaigns={isLoadingCampaigns} assets={assetsByContentId[item.id] || []}
      outstandPosts={item.status === "published" ? outstandPosts : undefined} performanceData={performanceData} />
  )

  return (
    <GroupableBoard rows={rows} fields={fields} defaultLabel={t("content.table.status")} getKey={item => item.id} renderCard={renderCard}
      headerClassName="min-h-[calc(3rem+1px)]"
      renderLayout={trends == null ? undefined : (toolbar, board) => <>
        {toolbar}
        <ContentBoardColumns trends={trends}>{board}</ContentBoardColumns>
      </>}>
      <DragDropContext onDragEnd={handleDragEnd}>
        <div className="grid w-full min-w-0 grid-flow-col auto-cols-fr items-start gap-4 pb-4">
          {Array.from(items, ([status, cards]) => (
            <div key={status} className="min-w-0 flex flex-col">
              <div className="bg-background rounded-t-md p-3 border-b border-x border-t flex-none">
                <div className="flex min-h-6 items-center justify-between">
                  <h3 className="font-medium text-sm">{t(`content.status.${status}`)}</h3>
                </div>
              </div>
              <Droppable droppableId={status}>
                {(provided) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className="bg-muted/30 rounded-b-md p-2 border-b border-x min-h-[100px]"
                  >
                    {cards.length ? (
                      cards.map((item, index) => (
                        <Draggable key={item.id} draggableId={item.id} index={index} isDragDisabled={readOnly}>
                          {(provided) => (
                            <div
                              ref={provided.innerRef}
                              {...provided.draggableProps}
                              {...provided.dragHandleProps}
                            >
                              {renderCard(item, nativeOrder)}
                            </div>
                          )}
                        </Draggable>
                      ))
                    ) : (
                      <div className="flex items-center justify-center h-24 text-sm text-muted-foreground">
                        No content items
                      </div>
                    )}
                    {provided.placeholder}
                  </div>
                )}
              </Droppable>
            </div>
          ))}
        </div>
      </DragDropContext>
    </GroupableBoard>
  )
}

