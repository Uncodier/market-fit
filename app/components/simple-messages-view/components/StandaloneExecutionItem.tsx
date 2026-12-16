import { useId, useState } from 'react'
import { ChevronDown, ChevronRight } from '@/app/components/ui/icons'
import { useRobotDashboardScope } from '@/app/context/robot-dashboard-scope'
import type { InstanceLog } from '../types'
import { getProcessActivity, isStepCompletedLog } from '../group-timeline-process'
import { ArtifactShownItem } from './ArtifactShownItem'
import { StepCompletedItem } from './StepCompletedItem'
import { MessageItem } from './MessageItem'
import { ExecutionDetailEntries } from './ExecutionDetailEntries'

type Props = { log: InstanceLog; selectedInstanceId?: string; isDarkMode: boolean; isBrowserVisible?: boolean }

function Disclosure({ log, selectedInstanceId, isDarkMode, isBrowserVisible }: Props) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const Icon = open ? ChevronDown : ChevronRight
  const isArtifact = (log.tool_name || log.toolName)?.toLowerCase() === 'show_artifact'
  const label = isArtifact ? 'Artifact details' : `${getProcessActivity(log).label} details`
  return <div>
    <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}
      className="flex items-center gap-2 py-1 text-xs text-muted-foreground hover:text-foreground">
      <Icon className="h-3.5 w-3.5" />{label}
    </button>
    <div id={id} hidden={!open}>
      {open && <ExecutionDetailEntries selectedInstanceId={selectedInstanceId} entries={[{ type: 'log', timestamp: log.created_at, data: log }]}
        renderEntry={entry => entry.type === 'log' && (isArtifact
          ? <ArtifactShownItem log={entry.data} isDarkMode={isDarkMode} isBrowserVisible={isBrowserVisible} />
          : isStepCompletedLog(log) ? <StepCompletedItem log={entry.data} isDarkMode={isDarkMode} />
            : <MessageItem log={entry.data} isDarkMode={isDarkMode} isBrowserVisible={isBrowserVisible} />)} />}
    </div>
  </div>
}

export function StandaloneExecutionItem(props: Props) {
  const scope = useRobotDashboardScope()
  return <Disclosure key={JSON.stringify([scope?.actorId, scope?.siteId, scope?.revision, props.selectedInstanceId, props.log.id])} {...props} />
}