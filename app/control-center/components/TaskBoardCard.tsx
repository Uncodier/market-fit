import { useRouter } from 'next/navigation'
import { formatDistanceToNow } from 'date-fns'
import { Badge } from '@/app/components/ui/badge'
import { Card, CardContent } from '@/app/components/ui/card'
import { MessageSquare } from '@/app/components/ui/icons'
import { cn } from '@/lib/utils'
import { navigateToLead } from '@/lib/navigation/navigation-helpers'
import type { ExtendedTask } from '../hooks/useControlCenterData'
import { TaskSelectionAvatar } from './TaskSelectionAvatar'

const STAGE_STYLES = {
  awareness: 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20',
  consideration: 'bg-yellow-500/10 text-yellow-700 dark:text-yellow-400 border-yellow-500/20',
  decision: 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/20',
  purchase: 'bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/20',
  retention: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-indigo-500/20',
  referral: 'bg-pink-500/10 text-pink-700 dark:text-pink-400 border-pink-500/20',
}

export function TaskBoardCard({ task, isSelected, onToggle, onOpen, isDragging, statusLabel }: {
  task: ExtendedTask
  isSelected: boolean
  onToggle: () => void
  onOpen: () => void
  isDragging?: boolean
  statusLabel?: string
}) {
  const router = useRouter()
  return <Card className={cn('mb-2 cursor-pointer transition-shadow duration-200 hover:shadow-md relative select-none',
    isDragging && 'shadow-lg', isSelected && 'ring-2 ring-primary/40 bg-primary/5')} onClick={onOpen}>
    <CardContent className="p-3">
      <div className="flex items-start justify-between min-w-0">
        <div className="flex gap-3 items-start min-w-0 flex-1">
          <TaskSelectionAvatar assigneeName={task.assigneeName?.trim() || task.assignee_details?.name}
            assigneeAvatarUrl={task.assigneeAvatarUrl} leadName={task.leadName?.trim() || task.leads?.name} isSelected={isSelected}
            onToggle={event => { event.stopPropagation(); onToggle() }} />
          <div className="flex flex-col min-w-0 flex-1">
            <h3 className="text-sm font-medium line-clamp-1 mb-1">
              {statusLabel ? <button type="button" className="text-left" onClick={event => { event.stopPropagation(); onOpen() }}>{task.title}</button> : task.title}
            </h3>
            <div className="flex items-center gap-2 min-w-0">
              {task.assigneeName && <span className="text-xs text-muted-foreground flex-shrink-0">{task.assigneeName}</span>}
              {task.leadName && task.lead_id && <button type="button"
                className="text-left text-xs text-muted-foreground truncate flex-grow min-w-0 cursor-pointer hover:text-primary transition-colors"
                onClick={event => {
                  event.stopPropagation()
                  if (task.lead_id && task.leadName) navigateToLead({ leadId: task.lead_id, leadName: task.leadName, router })
                }}>{task.leadName}</button>}
            </div>
          </div>
        </div>
        {task.serial_id && <div className="font-mono text-xs text-muted-foreground flex-shrink-0 ml-2">
          {task.serial_id.replace(/^([A-Z]+)-0*(\d+)$/, '$1-$2')}
        </div>}
      </div>
      <p className="text-xs text-muted-foreground mt-2 mb-2 line-clamp-2 min-h-[0.5rem]">{task.description || ''}</p>
      <div className="h-px bg-border/50 my-2" />
      <div className="flex items-center justify-between gap-2 mt-2">
        <div className="flex items-center gap-2">
          {statusLabel && <Badge variant="outline">{statusLabel}</Badge>}
          {task.stage && <Badge variant="outline" className={STAGE_STYLES[task.stage]}>
            {task.stage.charAt(0).toUpperCase() + task.stage.slice(1)}
          </Badge>}
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>{formatDistanceToNow(new Date(task.scheduled_date), { addSuffix: true })}</span>
          {!!task.comments_count && <span className="flex items-center gap-1"><MessageSquare className="h-3.5 w-3.5" />{task.comments_count}</span>}
        </div>
      </div>
    </CardContent>
  </Card>
}