"use client"

import { Deal, DEAL_STAGES } from "../types"
import { dealGroups } from "../deal-grouping"
import { getGroupMoveTarget, type GroupingField } from "@/lib/collections/grouping"
import { GroupedCardDrag } from '@/app/components/ui/grouped-card-drag'
import { Card, CardContent } from "@/app/components/ui/card"
import { Badge } from "@/app/components/ui/badge"
import { Building, Calendar, DollarSign, Clock } from "@/app/components/ui/icons"
import { Avatar, AvatarFallback } from "@/app/components/ui/avatar"
import { DragDropContext, Droppable, Draggable, DropResult } from "@hello-pangea/dnd"
import { cn } from "@/lib/utils"
import { useLocalization } from "@/app/context/LocalizationContext"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { Skeleton } from "@/app/components/ui/skeleton"

const STAGE_BORDER_COLORS: Record<string, string> = {
  prospecting: "border-b-blue-500 dark:border-b-blue-600",
  qualification: "border-b-indigo-500 dark:border-b-indigo-600",
  proposal: "border-b-purple-500 dark:border-b-purple-600",
  negotiation: "border-b-yellow-500 dark:border-b-yellow-600",
  closed_won: "border-b-emerald-500 dark:border-b-emerald-600",
  closed_lost: "border-b-rose-500 dark:border-b-rose-600",
}

const DEAL_SKELETON_CARD_COUNTS = [3, 2, 3, 2, 1, 1]

function DealCardSkeleton() {
  return (
    <Card className="mb-3 border-border/60 shadow-sm">
      <CardContent className="p-3">
        <div className="flex flex-col gap-1.5">
          <div>
            <div className="flex justify-between items-start mb-1.5 gap-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-12 shrink-0 mt-0.5" />
            </div>
            <div className="flex items-center gap-2 min-h-8">
              <Skeleton className="h-8 w-8 rounded-full shrink-0" />
              <Skeleton className="h-4 w-28" />
            </div>
          </div>
          <div className="flex items-center justify-between mt-1 pt-2 border-t border-border/40">
            <div className="flex items-center gap-3">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-5 w-24 rounded border" />
            </div>
            <Skeleton className="h-8 w-8 rounded-full shrink-0" />
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export function DealsKanbanSkeleton() {
  return (
    <div className="w-full min-w-0 overflow-x-auto pb-4">
      <div className="flex w-max min-w-full items-start gap-4 px-4 md:px-8">
        {DEAL_STAGES.map((stage, columnIndex) => (
          <div key={stage.id} className="w-80 max-w-full min-w-0 flex flex-col">
            <div
              className={cn(
                "bg-background/80 backdrop-blur-sm rounded-t-lg p-3.5 border-b-[3px] border-x border-t shadow-sm",
                STAGE_BORDER_COLORS[stage.id] || "border-b-primary/30"
              )}
            >
              <div className="flex items-center justify-between mb-0.5">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-5 w-6 rounded-full" />
              </div>
              <Skeleton className="h-3 w-14 mt-1" />
            </div>
            <div className="bg-muted/30 rounded-b-lg p-3 border-b border-x flex flex-col min-h-[150px]">
              {Array.from({ length: DEAL_SKELETON_CARD_COUNTS[columnIndex] ?? 2 }).map((_, cardIndex) => (
                <DealCardSkeleton key={cardIndex} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

interface DealsKanbanProps {
  deals: Deal[]
  field?: GroupingField<Deal>
  onDealClick: (deal: Deal, orderedDeals?: Deal[]) => void
  onUpdateDealStage?: (dealId: string, newStage: string) => void
}

export function DealsKanban({ deals, field, onDealClick, onUpdateDealStage }: DealsKanbanProps) {
  const { t } = useLocalization()
  const groups = dealGroups(deals, field, t('collectionGrouping.missing'))
  const formatCurrency = (amount: number | null, currency: string = 'USD') => {
    if (amount === null || amount === undefined) return "-"
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount)
  }

  const formatDate = (dateString: string | null) => {
    if (!dateString) return "No date"
    return new Date(dateString).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  }

  const formatTaskDate = (dateString: string | null) => {
    if (!dateString) return ""
    const date = new Date(dateString)
    const now = new Date()
    const isThisYear = date.getFullYear() === now.getFullYear()
    const isThisMonth = isThisYear && date.getMonth() === now.getMonth()
    
    if (isThisMonth) {
      return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    } else if (isThisYear) {
      return date.toLocaleDateString(undefined, { month: 'short' })
    } else {
      return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
    }
  }

  const onDragEnd = (result: DropResult) => {
    const { destination, source, draggableId } = result

    if (!onUpdateDealStage || field || result.reason !== 'DROP' || !destination || source.droppableId === destination.droppableId ||
        !DEAL_STAGES.some(stage => stage.id === destination.droppableId) ||
        !deals.some(deal => deal.id === draggableId && deal.stage === source.droppableId)) return

    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(50)
    }

    onUpdateDealStage(draggableId, destination.droppableId)
  }

  const move = field?.move
  const targets = new Map(groups.map(group => [group.key, move && getGroupMoveTarget(group, move)]))
  const board = (saving: boolean) => (
      <div className="w-full min-w-0 overflow-x-auto pb-4" aria-busy={saving || undefined}>
        <div className="flex w-max min-w-full items-start gap-4 px-4 md:px-8">
          {groups.map(({ key, label, rows: stageDeals }) => {
            const amounts = new Map<string, number>()
            for (const deal of stageDeals) {
              const currency = deal.currency || 'USD'
              amounts.set(currency, (amounts.get(currency) ?? 0) + (deal.amount || 0))
            }
            
            return (
              <div key={key} className="w-80 max-w-full min-w-0 flex flex-col">
                <div 
                  className={cn(
                    "bg-background/80 backdrop-blur-sm rounded-t-lg p-3.5 border-b-[3px] border-x border-t shadow-sm sticky top-0 z-10",
                    STAGE_BORDER_COLORS[key] || "border-b-primary/30"
                  )}
                >
                  <div className="flex items-center justify-between mb-0.5">
                    <h3 className="font-semibold text-xs uppercase tracking-wider text-foreground/80 flex items-center gap-2">
                      {label}
                    </h3>
                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-5 font-medium bg-secondary/50">
                      {stageDeals.length}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground font-medium">
                    {amounts.size ? [...amounts].map(([currency, amount]) => formatCurrency(amount, currency)).join(' · ') : formatCurrency(0)}
                  </p>
                </div>

                <Droppable droppableId={key} isDropDisabled={saving || (field ? targets.get(key) === undefined : !onUpdateDealStage)}>
                  {(provided, snapshot) => (
                    <div
                      ref={provided.innerRef}
                      {...provided.droppableProps}
                      className={cn(
                        "bg-muted/30 rounded-b-lg p-3 border-b border-x flex flex-col min-h-[150px] transition-colors",
                        snapshot.isDraggingOver && "bg-muted/60 border-primary/20 shadow-inner"
                      )}
                    >
                      {stageDeals.length > 0 ? (
                        stageDeals.map((deal, index) => (
                          <Draggable key={deal.id} draggableId={deal.id} index={index} isDragDisabled={saving || (field
                            ? !move || move.canMove?.(deal) === false || !groups.some(g => g.key !== key && targets.get(g.key) !== undefined)
                            : !onUpdateDealStage)}>
                            {(provided, snapshot) => (
                              <div
                                ref={provided.innerRef}
                                {...provided.draggableProps}
                                {...provided.dragHandleProps}
                              >
                                <Card 
                                  className={cn(
                                    "mb-3 cursor-pointer transition-all duration-200 border-border/60 hover:border-primary/40 relative group select-none",
                                    snapshot.isDragging ? "shadow-lg border-primary/50" : "shadow-sm hover:shadow-md"
                                  )}
                                  onClick={() => onDealClick(deal, groups.flatMap(group => group.rows))}
                                >
                                  <CardContent className="p-3">
                                    <div className="flex flex-col gap-1.5">
                                      {/* Title & Amount & Company */}
                                      <div>
                                        <div className="flex justify-between items-start mb-1.5 gap-2">
                                          <h3 className="text-sm font-semibold leading-tight line-clamp-2 group-hover:text-primary transition-colors">
                                            {deal.name}
                                          </h3>
                                          <span className="font-semibold text-[13px] text-foreground flex-shrink-0 mt-0.5">
                                            {formatCurrency(deal.amount, deal.currency)}
                                          </span>
                                        </div>
                                        <div className="text-xs text-muted-foreground flex items-center gap-2 min-h-8">
                                          {deal.contacts && deal.contacts.length > 0 ? (
                                            <div className="flex -space-x-2">
                                              {deal.contacts.slice(0, 3).map((contact, i) => (
                                                <Avatar key={contact.id || i} className="h-8 w-8 border-2 border-background shadow-sm relative z-10">
                                                  <AvatarFallback className="text-[11px] font-medium bg-primary/10 text-primary" title={contact.lead?.name || (t('deals.kanban.unknown') || "Unknown")}>
                                                    {(contact.lead?.name || contact.lead?.email || "U").substring(0, 2).toUpperCase()}
                                                  </AvatarFallback>
                                                </Avatar>
                                              ))}
                                              {deal.contacts.length > 3 && (
                                                <div className="h-8 w-8 rounded-full border-2 border-background bg-muted flex items-center justify-center text-[11px] font-medium text-muted-foreground shadow-sm relative z-20">
                                                  +{deal.contacts.length - 3}
                                                </div>
                                              )}
                                            </div>
                                          ) : (
                                            <Building className="h-4 w-4 flex-shrink-0 text-muted-foreground/70" />
                                          )}
                                          <span className="truncate text-sm">{deal.companies?.name || deal.company?.name || (t('deals.kanban.noCompany') || "No company")}</span>
                                        </div>
                                      </div>
                                      
                                      {/* Footer: Date, Next Activity & Owner */}
                                      <div className="flex items-center justify-between mt-1 pt-2 border-t border-border/40">
                                        <div className="flex items-center gap-3">
                                          <div className="flex items-center text-[11px] text-muted-foreground font-medium">
                                            {deal.expected_close_date ? (
                                              <>
                                                <Calendar className="h-3 w-3 mr-1.5 opacity-70" />
                                                {formatDate(deal.expected_close_date)}
                                              </>
                                            ) : (
                                              <span className="opacity-60 text-muted-foreground/70">{t('deals.kanban.noCloseDate') || 'No close date'}</span>
                                            )}
                                          </div>
                                          
                                          {/* Next Activity */}
                                          <div 
                                            className={cn(
                                              "flex items-center gap-1.5 text-[10px] px-1.5 py-0.5 rounded border max-w-[130px]",
                                              deal.next_task 
                                                ? "text-muted-foreground bg-muted/20 border-border/60 hover:bg-muted/40 transition-colors" 
                                                : "text-muted-foreground/60 bg-transparent border-transparent"
                                            )} 
                                            title={deal.next_task ? `${t('deals.kanban.nextActivity') || 'Next activity:'} ${deal.next_task.title}${deal.next_task.scheduled_date ? ` ${t('deals.kanban.on') || 'on'} ${formatTaskDate(deal.next_task.scheduled_date)}` : ''}` : `${t('deals.kanban.nextActivity') || 'Next activity:'} ${t('deals.kanban.notScheduled') || 'Not scheduled'}`}
                                          >
                                            <Clock size={10} className={cn("flex-shrink-0", deal.next_task ? "text-primary/60" : "text-muted-foreground/40")} />
                                            {deal.next_task ? (
                                              <span className="truncate flex items-center gap-1">
                                                <span className="truncate max-w-[65px] font-medium">{deal.next_task.title}</span>
                                                {deal.next_task.scheduled_date && (
                                                  <span className="flex-shrink-0 opacity-70 border-l border-border/50 pl-1">
                                                    {formatTaskDate(deal.next_task.scheduled_date)}
                                                  </span>
                                                )}
                                              </span>
                                            ) : (
                                              <span className="truncate">Not scheduled</span>
                                            )}
                                          </div>
                                        </div>
                                        
                                        <div className="flex items-center flex-shrink-0">
                                          {/* Owner Avatar */}
                                          {deal.owners && deal.owners.length > 0 && deal.owners[0].user && (
                                            <Avatar className="h-8 w-8 border-2 border-background shadow-sm relative z-20">
                                              <AvatarFallback className="text-[11px] font-medium bg-muted/80 text-foreground" title={deal.owners[0].user.name || deal.owners[0].user.email}>
                                                {(deal.owners[0].user.name || deal.owners[0].user.email).substring(0, 2).toUpperCase()}
                                              </AvatarFallback>
                                            </Avatar>
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  </CardContent>
                                </Card>
                              </div>
                            )}
                          </Draggable>
                        ))
                      ) : (
                        <div className="flex-1 flex flex-col justify-center min-h-[160px] py-4">
                          <EmptyCard
                            icon={<DollarSign className="text-muted-foreground/40" size={24} />}
                            title={t('deals.kanban.noDeals') || "No deals"}
                            description={t('deals.kanban.noDealsDescription') || "There are no deals in this stage yet."}
                            variant="fancy"
                            showShadow={false}
                            className="bg-transparent border-none shadow-none"
                            contentClassName="min-h-[160px] pb-0 p-2"
                          />
                        </div>
                      )}
                      {provided.placeholder}
                    </div>
                  )}
                </Droppable>
              </div>
            )
          })}
        </div>
      </div>
  )
  return move ? <GroupedCardDrag key={field.value} groups={groups} move={move} getKey={deal => deal.id}>{board}</GroupedCardDrag>
    : <DragDropContext onDragEnd={onDragEnd}>{board(false)}</DragDropContext>
}
