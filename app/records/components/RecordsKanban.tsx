"use client"

import { useSite } from "@/app/context/SiteContext"
import React, { useMemo } from "react"
import { Card, CardContent } from "@/app/components/ui/card"
import { Badge } from "@/app/components/ui/badge"
import { Button } from "@/app/components/ui/button"
import { DragDropContext, Droppable, Draggable } from "@hello-pangea/dnd"
import { isRealSiteId } from "@/lib/demo-utils"
import { cn } from "@/lib/utils"
import { format, formatDistanceToNow } from "date-fns"
import { Clock, CheckCircle2, FileText, Ban, Calendar, Folder, Users, GripHorizontal } from "@/app/components/ui/icons"
import type { RecordCategory, RecordItem } from "../actions"
import { useLocalization } from "@/app/context/LocalizationContext"
import { Checkbox } from "@/app/components/ui/checkbox"
import { DynamicFieldBadges } from "./DynamicFieldBadges"
import { recordGeneratedCover } from "../lib/record-generated-cover"
import type { OpenRecordFromView } from "../lib/record-navigation"
import { OpenRecordButton, RecordPropertiesButton } from "./RecordPropertyEditor"
import type { SaveRecordProperty } from "../lib/record-properties"
import { recordStatusGroups, recordStatusLabel } from "../lib/record-status"
import { groupTableRecords, type RecordGrouping } from "../lib/table-record-order"
import { memberGroupField } from "../lib/record-members"
import { useRecordCardMembers } from "../hooks/useRecordCardMembers"
import { useRecordBadgeLabels } from "../hooks/useRecordBadgeLabels"
import { useRecordKanbanMoves } from "../hooks/useRecordKanbanMoves"
import { RecordMemberStack } from "./RecordMemberStack"
import { RecordMemberAvatar } from "./RecordMemberAvatar"

export { RecordsKanbanSkeleton } from "./RecordsKanbanSkeleton"

interface KanbanPaginationState {
  page: number
  hasMore: boolean
  isLoading: boolean
}

interface RecordsKanbanProps {
  records: RecordItem[]
  sortBy: "newest" | "oldest" | "updated_at" | "title_asc" | "title_desc"
  onUpdateRecordStatus: (recordId: string, newStatus: string) => Promise<void>
  onRecordClick: OpenRecordFromView
  onSaveProperty?: SaveRecordProperty
  kanbanPagination: Record<string, KanbanPaginationState>
  onLoadMore: (status: string) => void
  totalCounts: Record<string, number>
  selectedRecords: Set<string>
  onToggleRecordSelection: (recordId: string) => void
  groupBy?: RecordGrouping
  categories?: RecordCategory[]
}

function getRecordStatuses(records: RecordItem[], t: (key: string) => string) {
  return recordStatusGroups(records).map(id => {
    const Icon = id === "archived" ? Ban : id === "active" || id === "published" ? CheckCircle2 : FileText
    return { id, name: recordStatusLabel(id, t), icon: <Icon className="h-4 w-4" /> }
  })
}

export function RecordsKanban({ 
  records, 
  sortBy, 
  onUpdateRecordStatus, 
  onRecordClick, onSaveProperty,
  kanbanPagination, 
  onLoadMore, 
  selectedRecords, 
  onToggleRecordSelection,
  groupBy = "status",
  categories = []
}: RecordsKanbanProps) {
  const { currentSite } = useSite()
  const { t } = useLocalization()

  const sortRecords = React.useCallback((recordA: RecordItem, recordB: RecordItem) => {
    const createdA = new Date(recordA.created_at || 0).getTime()
    const createdB = new Date(recordB.created_at || 0).getTime()
    const updateA = new Date(recordA.updated_at || recordA.created_at || 0).getTime()
    const updateB = new Date(recordB.updated_at || recordB.created_at || 0).getTime()

    if (sortBy === "newest") return createdB - createdA
    if (sortBy === "oldest") return createdA - createdB
    if (sortBy === "updated_at") return updateB - updateA
    if (sortBy === "title_asc") return recordA.title.localeCompare(recordB.title)
    if (sortBy === "title_desc") return recordB.title.localeCompare(recordA.title)
    return 0
  }, [sortBy])

  const members = useRecordCardMembers(records, currentSite?.id)
  const { labels, profiles } = members

  const missing = t('collectionGrouping.missing')
  const { groupedRecords, groupKeys, groupLabels } = useMemo(() => groupTableRecords([...records].sort(sortRecords), groupBy, missing),
    [records, sortRecords, groupBy, missing])
  const [localPages, setLocalPages] = React.useState<Record<string, number>>({})
  const groupingId = typeof groupBy === 'string' ? groupBy : groupBy.value
  const pageKey = React.useCallback((column: string) => JSON.stringify([currentSite?.id, groupingId, column]), [currentSite?.id, groupingId])

  const kanbanColumns = React.useMemo(() => {
    if (typeof groupBy !== 'string') return groupKeys.map(id => ({ id, name: groupLabels[id], icon: null }))
    if (groupBy === "status") {
      return getRecordStatuses(records, t)
    } else if (groupBy === "category") {
      const usedCategoryIds = new Set(records.map(r => r.category_id))
      return categories.filter(c => usedCategoryIds.has(c.id)).map(c => ({
        id: c.id,
        name: c.name,
        icon: <Folder className="h-4 w-4" />
      }))
    } else if (groupBy === "date") {
      const dateMap = new Map<string, { id: string, name: string, icon: React.ReactNode }>()
      records.forEach(r => {
        if (!r.created_at) return
        const key = format(new Date(r.created_at), "yyyy-MM")
        if (!dateMap.has(key)) {
          const d = new Date(r.created_at)
          dateMap.set(key, {
            id: key,
            name: format(d, "MMMM yyyy"),
            icon: <Calendar className="h-4 w-4" />
          })
        }
      })
      const cols = Array.from(dateMap.values())
      cols.sort((a, b) => b.id.localeCompare(a.id))
      return cols
    } else if (groupBy === "team_member") {
      return Object.keys(groupedRecords).map(memberId => ({
        id: memberId,
        name: memberId === "unassigned" ? "Unassigned" : (labels[memberId] || "Team member"),
        icon: memberId === "unassigned" ? <Users className="h-4 w-4" />
          : <RecordMemberAvatar name={labels[memberId]} src={profiles[memberId]?.avatar_url} decorative />,
      }))
    }
    return getRecordStatuses(records, t)
  }, [groupBy, records, categories, labels, profiles, groupedRecords, groupKeys, groupLabels, t])

  const recordsByStatus = useMemo(() => Object.fromEntries(kanbanColumns.map(({ id }) => {
    const rows = groupedRecords[id] ?? []
    const page = Object.hasOwn(kanbanPagination, id) ? kanbanPagination[id].page : localPages[pageKey(id)] ?? 1
    return [id, rows.slice(0, page * 50)]
  })), [groupedRecords, kanbanColumns, kanbanPagination, localPages, pageKey])
  const boardRecords = useMemo(() => Object.values(recordsByStatus).flat(), [recordsByStatus])
  const boardLabels = useRecordBadgeLabels(boardRecords, currentSite?.id)

  const moves = useRecordKanbanMoves({ siteId: currentSite?.id, groupBy, columns: kanbanColumns, groups: groupedRecords,
    categories, memberLabels: labels, save: onSaveProperty, saveNative: onUpdateRecordStatus, t })

  return (
    <DragDropContext onBeforeDragStart={moves.onBeforeDragStart} onDragEnd={moves.onDragEnd}>
      <div className="w-full min-w-0 overflow-x-auto pb-4" aria-busy={moves.saving || undefined}>
        <div className="flex w-max min-w-full items-start gap-4 px-4 md:px-8 pb-4">
          {kanbanColumns.map(status => (
            <div key={status.id} className="w-80 max-w-full min-w-0 flex flex-col">
              <div className="bg-background rounded-t-md p-3 border-b border-x border-t">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {status.icon}
                    <h3 className="font-medium text-sm">{status.name}</h3>
                  </div>
                  <Badge variant="outline" className="text-xs">
                    {groupedRecords[status.id]?.length ?? 0}
                  </Badge>
                </div>
              </div>
              <Droppable droppableId={status.id} isDropDisabled={!moves.canDrop(status.id)}>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={cn(
                      "bg-muted/30 rounded-b-md p-2 border-b border-x flex-1 flex flex-col min-h-[150px]",
                      snapshot.isDraggingOver && "bg-muted/50"
                    )}
                  >
                    {recordsByStatus[status.id]?.length > 0 ? (
                      recordsByStatus[status.id].map((record, index) => {
                        let coverUrl: string | null = null;
                        let coverFieldName: string | null = null;
                        
                        const templateFields = record.category?.template_fields || [];
                        for (const field of templateFields) {
                          const value = record.data?.[field.name];
                          if (field.hidden) continue;
                          
                          const generated = record.site_id === currentSite?.id && recordGeneratedCover(field, value, record.site_id);
                          if (generated) {
                            coverUrl = generated;
                            coverFieldName = field.name;
                            break;
                          } else if (field.type === 'file' && typeof value === 'string' && value.match(/\.(jpeg|jpg|gif|png|webp|svg)$/i)) {
                            coverUrl = value;
                            coverFieldName = field.name;
                            break;
                          }
                        }

                        const openRecord = () => onRecordClick(record.id, [...new Set(kanbanColumns.flatMap(column => recordsByStatus[column.id].map(item => item.id)))])
                        const categoryLabel = record.category?.name.trim() || t("records.uncategorized") || "Uncategorized"
                        const groupedMultiMember = groupBy === "team_member" && memberGroupField(record)?.relationCardinality === "many"
                        return (
                        <Draggable key={record.id} draggableId={groupedMultiMember ? `${status.id}:${record.id}` : record.id}
                          index={index} isDragDisabled={!moves.canDrag(record, status.id)}>
                          {(provided, snapshot) => (
                            <div
                              ref={provided.innerRef}
                              {...provided.draggableProps}
                            >
                              <Card
                                className={cn(
                                  "group/record mb-2 cursor-pointer transition-shadow duration-200 hover:shadow-md relative select-none overflow-hidden",
                                  snapshot.isDragging && "shadow-lg",
                                  selectedRecords.has(record.id) && "ring-2 ring-primary/40 bg-primary/5"
                                )}
                                onClick={event => { if (!event.defaultPrevented) openRecord() }}
                              >
                                {coverUrl && (
                                  <div className="w-full h-28 bg-muted relative border-b border-border/10">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={coverUrl} alt={record.title} className="w-full h-full object-cover" loading="lazy" draggable={false} />
                                  </div>
                                )}
                                <CardContent className={cn("p-3", coverUrl && "pt-3")}>
                                  <div className="flex items-start justify-between min-w-0 mb-1">
                                    <div className="flex gap-3 items-start min-w-0 flex-1">
                                      <Checkbox
                                        disabled={record.record_can_edit === false}
                                        aria-label={`Select ${record.title}`}
                                        checked={selectedRecords.has(record.id)}
                                        onCheckedChange={() => onToggleRecordSelection(record.id)}
                                        onClick={(e) => e.stopPropagation()}
                                        className="mt-0.5"
                                      />
                                      <div {...provided.dragHandleProps} aria-label={provided.dragHandleProps ? `${t('collectionGrouping.moveCard')}: ${record.title}` : undefined}
                                        className={cn('flex min-w-0 flex-1 items-center gap-1', provided.dragHandleProps && 'cursor-grab rounded focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing')}>
                                        {provided.dragHandleProps && <GripHorizontal className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
                                        <h3 className="text-sm font-medium line-clamp-1">{record.title}</h3>
                                      </div>
                                      {onSaveProperty && record.site_id === currentSite?.id && isRealSiteId(record.site_id) && <RecordPropertiesButton record={record} onSave={onSaveProperty} includeMetadata compact />}
                                      <OpenRecordButton title={record.title} onOpen={openRecord} />
                                    </div>
                                  </div>

                                  <p className="text-xs text-muted-foreground mt-2 mb-2 line-clamp-2 min-h-[0.5rem] ml-7">
                                    {record.description || (t("records.kanban.noDescription") || "No description")}
                                  </p>

                                  <div className="ml-7 mb-2">
                                    <DynamicFieldBadges 
                                      record={record} 
                                      limit={3} 
                                      className="mt-0" 
                                      hideTeamMembers
                                      boardLabels={record.site_id === currentSite?.id ? boardLabels : {}}
                                      ignoreFields={coverFieldName ? [coverFieldName] : undefined}
                                    />
                                  </div>

                                  {/* Separator */}
                                  <div className="h-px bg-border/50 my-2 ml-7" />

                                  {/* Card footer: Category badge on left, time on right */}
                                  <div className="flex items-center justify-between gap-2 mt-2 ml-7">
                                    <Badge variant="outline" title={categoryLabel} className="min-w-0 max-w-full bg-primary/5 text-primary border-primary/20">
                                      <span className="truncate">{categoryLabel}</span>
                                    </Badge>

                                    <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                                      <RecordMemberStack record={record} members={members} omit={groupBy === "team_member" ? status.id : undefined} />
                                      <div className="flex items-center text-[10px] text-muted-foreground">
                                        <Clock className="h-3 w-3 mr-1" />
                                        <span>
                                          {record.created_at ? formatDistanceToNow(new Date(record.created_at), { addSuffix: true }) : (t("records.unknown") || "Unknown")}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                </CardContent>
                              </Card>
                            </div>
                          )}
                        </Draggable>
                        )
                      })
                    ) : (
                      <div className="flex items-center justify-center h-24 text-sm text-muted-foreground">
                        {t('records.kanban.noRecords') || 'No records found'}
                      </div>
                    )}
                    {provided.placeholder}
                    
                    {/* Load More Button */}
                    {((Object.hasOwn(kanbanPagination, status.id) && kanbanPagination[status.id].hasMore) || groupedRecords[status.id]?.length > recordsByStatus[status.id].length) && (
                      <div className="flex justify-center mt-2">
                        <Button
                          variant="outline"
                          onClick={() => {
                            if (Object.hasOwn(kanbanPagination, status.id)) onLoadMore(status.id)
                            else { const key = pageKey(status.id); setLocalPages(prev => ({ ...prev, [key]: (prev[key] ?? 1) + 1 })) }
                          }}
                          disabled={Object.hasOwn(kanbanPagination, status.id) && kanbanPagination[status.id].isLoading}
                          className="w-full max-w-xs"
                          size="sm"
                        >
                          {Object.hasOwn(kanbanPagination, status.id) && kanbanPagination[status.id].isLoading ? (
                            <div className="flex items-center gap-2">
                              <div className="h-4 w-4 animate-pulse bg-muted rounded" />
                              <span>{t('records.kanban.loading') || 'Loading'}</span>
                            </div>
                          ) : (t('records.kanban.loadMore') || "Load More")}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </Droppable>
            </div>
          ))}
        </div>
      </div>
    </DragDropContext>
  )
}