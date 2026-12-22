import React from 'react'
import {
  Brain,
  ChevronDown,
  ChevronRight,
  ListTodo,
  Loader,
  Server,
  Zap,
} from '@/app/components/ui/icons'
import ReactMarkdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { markdownComponents } from '../utils/markdownComponents'
import { isRequirementExecution } from '../log-provenance'
import { InstancePlan } from '../types'
import {
  formatProcessDuration,
  getFinishedProcessCountLabel,
  getProcessHeader,
  isStepCompletedLog,
  processGroupLogs,
  splitProcessAnswer,
  type ProcessActivityKind,
  type ProcessGroup,
  type ProcessGroupEntry,
} from '../group-timeline-process'
import { ToolCallItem } from './ToolCallItem'
import { StepCompletedItem } from './StepCompletedItem'
import { CompletedPlanCard } from './CompletedPlanCard'
import { InstanceLogCopyFeedbackBar } from './InstanceLogCopyFeedbackBar'
import { InstanceNodeChildren } from './InstanceNodeChildren'
import { RobotAnswerBody, privateAnswerId } from './RobotAnswerBody'
import { ConversationAnswerContent } from './ConversationMessages'
import { ExecutionDetailEntries } from './ExecutionDetailEntries'

interface ProcessGroupItemProps {
  group: ProcessGroup
  selectedInstanceId?: string
  isDarkMode: boolean
  isExpanded: boolean
  isLive?: boolean
  onToggleExpand: (groupId: string) => void
  collapsedToolDetails: Set<string>
  onToggleToolDetails: (logId: string) => void
  isBrowserVisible?: boolean
  onEditPlan?: (plan: InstancePlan) => void
}

function ActivityIcon({ kind }: { kind: ProcessActivityKind }) {
  if (kind === 'tool') return <Zap className="h-3.5 w-3.5 shrink-0" />
  if (kind === 'step') return <ListTodo className="h-3.5 w-3.5 shrink-0" />
  if (kind === 'infrastructure') return <Server className="h-3.5 w-3.5 shrink-0" />
  return <Brain className="h-3.5 w-3.5 shrink-0" />
}

function ProcessEntryBody({
  entry,
  isDarkMode,
  collapsedToolDetails,
  onToggleToolDetails,
  isBrowserVisible,
  onEditPlan,
}: {
  entry: ProcessGroupEntry
  isDarkMode: boolean
  collapsedToolDetails?: Set<string>
  onToggleToolDetails?: (logId: string) => void
  isBrowserVisible?: boolean
  onEditPlan?: (plan: InstancePlan) => void
}) {
  if (entry.type === 'completed_plan') {
    return <CompletedPlanCard plan={entry.data} onEditPlan={onEditPlan} />
  }

  const log = entry.data
  if (isStepCompletedLog(log) || (log.tool_name === 'structured_output' && log.tool_args?.event === 'step_completed')) {
    return <StepCompletedItem log={log} isDarkMode={isDarkMode} />
  }

  if (log.log_type === 'tool_call' || log.log_type === 'tool_result') {
    return (
      <ToolCallItem
        log={log}
        isDarkMode={isDarkMode}
        collapsedToolDetails={collapsedToolDetails}
        onToggleToolDetails={onToggleToolDetails}
        isBrowserVisible={isBrowserVisible}
      />
    )
  }

  const text = (log.message || '').trim()
  if (!text) return null
  if (privateAnswerId(log)) return <RobotAnswerBody log={log} />

  return (
    <div className="text-xs leading-relaxed text-muted-foreground prose prose-sm max-w-none dark:prose-invert prose-p:my-1">
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} components={markdownComponents}>
        {text}
      </ReactMarkdown>
    </div>
  )
}

export function ProcessGroupItem({
  group,
  selectedInstanceId,
  isDarkMode,
  isExpanded,
  isLive = false,
  onToggleExpand,
  collapsedToolDetails,
  onToggleToolDetails,
  isBrowserVisible = false,
  onEditPlan,
}: ProcessGroupItemProps) {
  const panelId = React.useId()
  const logs = processGroupLogs(group)
  const { processLogs, answer } = splitProcessAnswer(logs)
  const processLogIds = new Set(processLogs.map((log) => log.id))
  const processEntries = group.entries.filter((entry) =>
    entry.type === 'completed_plan' || (entry.type === 'log' && processLogIds.has(entry.data.id))
  )
  const summary = group.requirementActivity
  const activity = !summary && getProcessHeader(
    isLive ? group.entries : processEntries,
    isLive,
    answer?.created_at
  )
  const showAccordion = processEntries.length > 0 || isLive

  return (
    <div className="group w-full min-w-0 overflow-hidden">
      {summary && processEntries.length > 0 && (
        <div className="flex min-w-0 items-center gap-2 whitespace-nowrap py-1 text-xs font-medium text-muted-foreground">
          <span aria-hidden="true">▸</span>
          <Brain aria-hidden={true} className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{isLive && !answer ? 'Working' : 'Worked'} · {getFinishedProcessCountLabel(summary.steps)} · {formatProcessDuration(summary.elapsedMs)}</span>
          {summary.failed && <span className="text-destructive">Tool error</span>}
        </div>
      )}
      {answer && (
        <ConversationAnswerContent compact={isBrowserVisible}>
          {isRequirementExecution(answer) && <p className="text-xs font-medium text-muted-foreground">Requirement result</p>}
          <RobotAnswerBody log={answer} />
        </ConversationAnswerContent>
      )}

      {activity && showAccordion && (
        <div className="w-full min-w-[min(100%,450px)] overflow-hidden max-w-[calc(100%-80px)] lg:max-w-3xl">
          <button
            type="button"
            aria-controls={panelId}
            aria-expanded={isExpanded}
            className="flex items-center gap-2 py-1 text-left text-xs text-muted-foreground hover:text-foreground transition-colors"
            onClick={() => onToggleExpand(group.groupId)}
            title={isExpanded ? 'Hide thought process' : 'Show thought process'}
          >
            {isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0" />
            )}
            <ActivityIcon kind={activity.kind} />
            <span className="font-medium truncate">{activity.label}</span>
            {isLive && <Loader className="h-3.5 w-3.5 shrink-0 text-muted-foreground animate-spin" />}
          </button>

          <div id={panelId} hidden={!isExpanded} className="mt-2 mb-3 pl-6 border-l-2 border-border/50 space-y-4">
            {isExpanded && <ExecutionDetailEntries entries={processEntries} selectedInstanceId={selectedInstanceId}
              renderEntry={(entry, hydrated) => (
                <ProcessEntryBody
                  entry={entry}
                  isDarkMode={isDarkMode}
                  collapsedToolDetails={hydrated ? undefined : collapsedToolDetails}
                  onToggleToolDetails={hydrated ? undefined : onToggleToolDetails}
                  isBrowserVisible={isBrowserVisible}
                  onEditPlan={onEditPlan}
                />
              )} />}
          </div>
        </div>
      )}

      {answer && !privateAnswerId(answer) && (
        <div
          className={`mt-2 w-full min-w-0 ${isBrowserVisible ? 'pl-3' : 'pl-8'}`}
        >
          {answer.instance_id ? (
            <InstanceNodeChildren
              parentLogId={answer.id}
              instanceId={answer.instance_id}
              toolbarRowClassName="opacity-0 pointer-events-none transition-opacity duration-200 group-hover:opacity-100 group-hover:pointer-events-auto"
              leading={
                <InstanceLogCopyFeedbackBar
                  logId={answer.id}
                  details={answer.details as Record<string, unknown> | undefined}
                  textToCopy={answer.message || ''}
                  enableRecordActions
                  userPrompt={group.userPrompt}
                  instanceId={answer.instance_id}
                />
              }
            />
          ) : (
            <div className="opacity-0 pointer-events-none transition-opacity duration-200 group-hover:opacity-100 group-hover:pointer-events-auto">
              <InstanceLogCopyFeedbackBar
                logId={answer.id}
                details={answer.details as Record<string, unknown> | undefined}
                textToCopy={answer.message || ''}
                enableRecordActions
                userPrompt={group.userPrompt}
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
