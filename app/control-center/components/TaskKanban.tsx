"use client"

import React from "react"
import { Badge } from "@/app/components/ui/badge"
import { Button } from "@/app/components/ui/button"
import { DragDropContext, Droppable, Draggable, type DropResult } from "@hello-pangea/dnd"
import { TaskBoardCard } from "./TaskBoardCard"
import type { ExtendedTask, KanbanPaginationState } from "../hooks/useControlCenterData"
import { isTaskStatus } from "../task-data"
import { cn } from "@/lib/utils"
import { Clock, PlayCircle, CheckCircle2, XCircle, Ban } from "@/app/components/ui/icons"
import { useSite } from "@/app/context/SiteContext"
import { toast } from "sonner"

import { useLocalization } from "@/app/context/LocalizationContext"

interface TaskKanbanProps {
  tasks: ExtendedTask[]
  sortBy: "priority" | "newest" | "oldest" | "dueDateNearest" | "dueDateOldest"
  readOnly: boolean
  onUpdateTaskStatus: (taskId: string, newStatus: string, position: number) => Promise<void>
  onTaskClick: (task: ExtendedTask, order?: ExtendedTask[]) => void
  kanbanPagination: Record<string, KanbanPaginationState>
  onLoadMore: (status: string) => void
  totalCounts: Record<string, number>
  selectedTasks: Set<string>
  onToggleTaskSelection: (taskId: string) => void
}

// Define task statuses
const getTaskStatuses = (t: (key: string) => string) => [
  { id: "pending", name: t('controlCenter.status.pending') || "Pending", icon: <Clock className="h-4 w-4" /> },
  { id: "in_progress", name: t('controlCenter.status.inProgress') || "In Progress", icon: <PlayCircle className="h-4 w-4" /> },
  { id: "completed", name: t('controlCenter.status.completed') || "Completed", icon: <CheckCircle2 className="h-4 w-4" /> },
  { id: "failed", name: t('controlCenter.status.failed') || "Failed", icon: <XCircle className="h-4 w-4" /> },
  { id: "canceled", name: t('controlCenter.status.canceled') || "Canceled", icon: <Ban className="h-4 w-4" /> }
]

export function TaskKanban({ tasks, sortBy, readOnly, onUpdateTaskStatus, onTaskClick, kanbanPagination, onLoadMore, totalCounts, selectedTasks, onToggleTaskSelection }: TaskKanbanProps) {
  const { t } = useLocalization()
  const { currentSite } = useSite()
  const [optimistic, setOptimistic] = React.useState<{ base: ExtendedTask[]; rows: ExtendedTask[] } | null>(null)
  const localTasks = optimistic?.base === tasks ? optimistic.rows : tasks
  const pending = React.useRef(false)
  const [saving, setSaving] = React.useState(false)

  const TASK_STATUSES = getTaskStatuses(t)

  const sortTasks = React.useCallback((taskA: ExtendedTask, taskB: ExtendedTask) => {
    if (sortBy === "priority") {
      const priorityDiff = (taskB.priority || 0) - (taskA.priority || 0)
      if (priorityDiff !== 0) return priorityDiff

      const scheduleA = new Date(taskA.scheduled_date || 0).getTime()
      const scheduleB = new Date(taskB.scheduled_date || 0).getTime()
      return scheduleA - scheduleB
    }

    if (sortBy === "dueDateNearest") {
      const dueDateA = new Date(taskA.scheduled_date || 0).getTime()
      const dueDateB = new Date(taskB.scheduled_date || 0).getTime()
      return dueDateA - dueDateB
    }

    if (sortBy === "dueDateOldest") {
      const dueDateA = new Date(taskA.scheduled_date || 0).getTime()
      const dueDateB = new Date(taskB.scheduled_date || 0).getTime()
      return dueDateB - dueDateA
    }

    const createdA = new Date(taskA.created_at || 0).getTime()
    const createdB = new Date(taskB.created_at || 0).getTime()
    return sortBy === "newest" ? createdB - createdA : createdA - createdB
  }, [sortBy])

  const tasksByStatus = TASK_STATUSES.reduce((acc, status) => {
    const statusTasks = localTasks
      .filter(task => task.status === status.id)
      .sort(sortTasks)
    
    // Apply pagination: show up to 50 tasks per column initially, then load more
    const pagination = kanbanPagination[status.id]
    const itemsPerPage = 50
    const maxItems = pagination.page * itemsPerPage
    
    acc[status.id] = statusTasks.slice(0, maxItems)
    return acc
  }, {} as Record<string, ExtendedTask[]>)

  // Helper function to check if there are more tasks to load for a status
  const hasMoreTasks = (statusId: string) => {
    const allStatusTasks = localTasks.filter(task => task.status === statusId)
    const pagination = kanbanPagination[statusId]
    const itemsPerPage = 50
    const maxItems = pagination.page * itemsPerPage
    
    // Show load more if:
    // 1. We have exactly the max items displayed (indicating there might be more)
    // 2. OR the pagination state indicates there are more items available
    return allStatusTasks.length >= maxItems || pagination.hasMore
  }

  // Handle drag end
  const handleDragEnd = async (result: DropResult) => {
    const { destination, source, draggableId } = result

    if (readOnly || pending.current || result.reason !== 'DROP' || !destination || !isTaskStatus(destination.droppableId) || !isTaskStatus(source.droppableId)) return

    if (
      destination.droppableId === source.droppableId &&
      destination.index === source.index
    ) {
      return
    }

    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(50)
    }

    const newStatus = destination.droppableId
    const sourceStatus = source.droppableId
    const destinationTasks = tasksByStatus[newStatus]
    const draggedTask = localTasks.find(t => t.id === draggableId)
    
    if (!draggedTask || !currentSite || draggedTask.site_id !== currentSite.id || draggedTask.status !== sourceStatus) return

    // Calculate new priority based on position
    let newPriority: number
    
    // Check if moving within same column or to different column
    const isMovingWithinColumn = sourceStatus === newStatus
    const sourceIndex = source.index
    const destIndex = destination.index
    
    if (destinationTasks.length === 0) {
      // Empty column, start with a high number
      newPriority = 1000
    } else if (destIndex === 0) {
      // Moving to first position
      newPriority = (destinationTasks[0].priority || 0) + 1
    } else if (destIndex >= destinationTasks.length) {
      // Moving to last position
      newPriority = (destinationTasks[destinationTasks.length - 1].priority || 0) - 1
    } else {
      // Moving between two cards
      if (isMovingWithinColumn) {
        // Within same column: check direction
        if (sourceIndex < destIndex) {
          // Moving down: take priority of the card that will be below (current destIndex)
          newPriority = destinationTasks[destIndex].priority || 0
        } else {
          // Moving up: take priority of the card that will be above (current destIndex - 1)
          newPriority = destinationTasks[destIndex - 1].priority || 0
        }
      } else {
        // Moving to different column: take priority of the card above (destIndex - 1)
        newPriority = destinationTasks[destIndex - 1].priority || 0
      }
    }

    // Update local state immediately for responsiveness
    const move = { base: tasks, rows: localTasks.map(task => task.id === draggableId
      ? { ...task, status: newStatus, priority: newPriority } : task) }
    setOptimistic(move)
    pending.current = true
    setSaving(true)

    // Call the database function to reorder priorities
    try {
      // The RPC updates both priority and status. Do not follow it with a second status write.
      await onUpdateTaskStatus(draggableId, newStatus, destIndex + 1)

      // Show success toast
      toast.success(
        source.droppableId !== newStatus 
          ? `Task moved to ${TASK_STATUSES.find(s => s.id === newStatus)?.name}`
          : "Task reordered successfully"
      )

    } catch {
      // If server update fails, revert local state
      setOptimistic(current => current === move ? null : current)
      toast.error("Failed to update task position")
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return (
    <DragDropContext onDragEnd={handleDragEnd}>
      <div className="w-full min-w-0 overflow-x-auto pb-4">
        <div className="flex w-max min-w-full items-start gap-4 px-4 md:px-8 pb-4">
          {TASK_STATUSES.map(status => (
            <div key={status.id} className="w-80 max-w-full min-w-0 flex flex-col">
              <div className="bg-background rounded-t-md p-3 border-b border-x border-t">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {status.icon}
                    <h3 className="font-medium text-sm">{status.name}</h3>
                  </div>
                  <Badge variant="outline" className="text-xs">
                    {totalCounts[status.id] || 0}
                  </Badge>
                </div>
              </div>
              <Droppable droppableId={status.id}>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={cn(
                      "bg-muted/30 rounded-b-md p-2 border-b border-x flex-1 flex flex-col min-h-[150px]",
                      snapshot.isDraggingOver && "bg-muted/50"
                    )}
                  >
                    {tasksByStatus[status.id]?.length > 0 ? (
                      tasksByStatus[status.id].map((task, index) => (
                        <Draggable key={task.id} draggableId={task.id} index={index} isDragDisabled={readOnly || saving || task.site_id !== currentSite?.id}>
                          {(provided, snapshot) => (
                            <div
                              ref={provided.innerRef}
                              {...provided.draggableProps}
                              {...provided.dragHandleProps}
                            >
                              <TaskBoardCard task={task} isSelected={selectedTasks.has(task.id)}
                                isDragging={snapshot.isDragging} onToggle={() => onToggleTaskSelection(task.id)}
                                onOpen={() => onTaskClick(task, TASK_STATUSES.flatMap(status => tasksByStatus[status.id]))} />
                            </div>
                          )}
                        </Draggable>
                      ))
                    ) : (
                      <div className="flex items-center justify-center h-24 text-sm text-muted-foreground">
                        {t('controlCenter.kanban.noTasks') || 'No tasks found'}
                      </div>
                    )}
                    {provided.placeholder}
                    
                    {/* Load More Button */}
                    {hasMoreTasks(status.id) && (
                      <div className="flex justify-center mt-2">
                        <Button
                          variant="outline"
                          onClick={() => onLoadMore(status.id)}
                          disabled={kanbanPagination[status.id].isLoading}
                          className="w-full max-w-xs"
                          size="sm"
                        >
                          {kanbanPagination[status.id].isLoading ? (
                            <div className="flex items-center gap-2">
                              <div className="h-4 w-4 animate-pulse bg-muted rounded" />
                              <span>{t('controlCenter.kanban.loading') || 'Loading'}</span>
                            </div>
                          ) : (t('controlCenter.kanban.loadMore') || "Load More")}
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