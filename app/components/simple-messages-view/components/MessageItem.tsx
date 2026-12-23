import React from 'react'
import { File } from "@/app/components/ui/icons"
import { Avatar, AvatarFallback } from "@/app/components/ui/avatar"
import type { InstanceLog } from '../types'
import { isOperationalNotice } from '../log-provenance'
import { formatTime } from '../utils'
import { useUserProfile } from '../hooks/useUserProfile'
import ReactMarkdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { markdownComponents } from '../utils/markdownComponents'
import { InstanceNodeChildren } from './InstanceNodeChildren'
import { InstanceLogCopyFeedbackBar } from './InstanceLogCopyFeedbackBar'
import { UserWorkflowMeta } from './UserWorkflowMeta'
import { RobotAnswerBody, privateAnswerId } from './RobotAnswerBody'
import { ConversationAnswer, ConversationUserMessage } from './ConversationMessages'

interface MessageItemProps {
  log: InstanceLog
  isDarkMode: boolean
  isBrowserVisible?: boolean
  collapsedSystemMessages?: Set<string>
  onToggleSystemMessageCollapse?: (messageId: string) => void
  onCancelWorkflow?: (logId: string) => void
  isCancellingWorkflow?: boolean
  userPrompt?: string
}

export const MessageItem: React.FC<MessageItemProps> = ({
  log,
  isDarkMode,
  isBrowserVisible = false,
  onCancelWorkflow,
  isCancellingWorkflow = false,
  userPrompt,
}: MessageItemProps) => {
  const { userProfile } = useUserProfile(log.user_id || null)
  const status = log.details?.status

  if (log.log_type === 'user_action') {
    return (
      <ConversationUserMessage name={userProfile?.name} avatar={userProfile?.avatar_url}
        compact={isBrowserVisible} time={formatTime(new Date(log.created_at))} isDarkMode={isDarkMode}
        attachments={log.details?.attachments && Array.isArray(log.details.attachments) && log.details.attachments.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {log.details.attachments.map((attachment: { url: string; name?: string; type?: string }, index: number) => {
              const isImage = attachment.type?.startsWith('image/')
              return (
                <div key={index} className="relative group">
                  {isImage ? (
                    <img
                      src={attachment.url}
                      alt={attachment.name || `Attachment ${index + 1}`}
                      className="w-16 h-16 object-cover rounded-lg border dark:border-white/5 border-black/5 cursor-pointer hover:opacity-80 transition-opacity"
                      onClick={() => window.open(attachment.url, '_blank')}
                    />
                  ) : (
                    <div
                      className="w-16 h-16 bg-muted rounded-lg border dark:border-white/5 border-black/5 cursor-pointer hover:opacity-80 transition-opacity flex items-center justify-center"
                      onClick={() => window.open(attachment.url, '_blank')}
                    >
                      <File className="w-8 h-8 text-muted-foreground" />
                    </div>
                  )}
                  <div className="absolute bottom-0 left-0 right-0 bg-black/50 text-white text-xs p-1 rounded-b-lg opacity-0 group-hover:opacity-100 transition-opacity truncate">
                    {attachment.name || `Attachment ${index + 1}`}
                  </div>
                </div>
              )
            })}
          </div>
        )}>
          <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} components={markdownComponents}>
            {log.message}
          </ReactMarkdown>
          <UserWorkflowMeta
            log={log}
            onCancel={onCancelWorkflow}
            isCancelling={isCancellingWorkflow}
          />
      </ConversationUserMessage>
    )
  }

  if (isOperationalNotice(log)) {
    const error = log.log_type === 'error' || log.level === 'error' || log.level === 'critical'
    return <div role={error ? 'alert' : 'status'} className={`min-w-0 break-words text-sm ${isBrowserVisible ? 'pl-3' : 'pl-8'} ${error ? 'text-destructive' : 'text-muted-foreground'}`}>
      <RobotAnswerBody log={log} />
    </div>
  }

  return (
    <ConversationAnswer compact={isBrowserVisible} header={<>
        <div className="relative">
          <Avatar className={`h-7 w-7 border ${
            log.log_type === 'system' ? 'border-blue-500/20' :
            log.log_type === 'agent_action' ? 'border-primary/20' :
            log.log_type === 'error' ? 'border-red-500/20' :
            'border-gray-500/20'
          }`}>
            <AvatarFallback className={`${
              log.log_type === 'system' ? 'bg-blue-500/10 text-blue-600' :
              log.log_type === 'agent_action' ? 'bg-primary/10 text-primary' :
              log.log_type === 'error' ? 'bg-red-500/10 text-red-600' :
              'bg-gray-500/10 text-gray-600'
            }`}>
              {log.log_type === 'system' ? 'S' :
               log.log_type === 'agent_action' ? 'A' :
               log.log_type === 'error' ? 'E' :
               log.log_type === 'tool_call' ? 'T' :
               log.log_type === 'tool_result' ? 'R' : 'I'}
            </AvatarFallback>
          </Avatar>
        </div>
        <span className={`text-sm font-medium ${
          log.log_type === 'system' ? 'text-blue-600' :
          log.log_type === 'agent_action' ? 'text-primary' :
          log.log_type === 'error' ? 'text-red-600' :
          'text-muted-foreground'
        }`}>
          {log.log_type.replace('_', ' ').replace(/\b\w/g, l => l.toUpperCase())}
        </span>
        <span className={`text-xs px-2 py-1 rounded ${
          log.level === 'error' ? 'bg-red-100 text-red-700' :
          log.level === 'warn' ? 'bg-yellow-100 text-yellow-700' :
          log.level === 'info' ? 'bg-blue-100 text-blue-700' :
          'bg-gray-100 text-gray-700'
        }`}>
          {log.level}
        </span>
        <span className="text-xs text-muted-foreground">
          {formatTime(new Date(log.created_at))}
        </span>

        {/* Status badge - only show for pending status */}
        {status === 'pending' && (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full font-inter text-xs font-medium border bg-yellow-100/90 text-yellow-800 border-yellow-200 dark:bg-yellow-900/20 dark:text-yellow-400 dark:border-yellow-800">
            <div className="w-2 h-2 bg-yellow-600 rounded-full font-inter animate-pulse"></div>
            Pending
          </span>
        )}

      </>} actions={!privateAnswerId(log) && <div className={`mt-2 w-full min-w-0 ${isBrowserVisible ? 'pl-3' : 'pl-8'}`}>
        {log.instance_id ? (
          <InstanceNodeChildren
            parentLogId={log.id}
            instanceId={log.instance_id}
            toolbarRowClassName="opacity-0 pointer-events-none transition-opacity duration-200 group-hover:opacity-100 group-hover:pointer-events-auto"
            leading={
              <InstanceLogCopyFeedbackBar
                logId={log.id}
                details={log.details as Record<string, unknown> | undefined}
                textToCopy={log.message || ''}
                enableRecordActions
                userPrompt={userPrompt}
                instanceId={log.instance_id}
              />
            }
          />
        ) : (
          <div className="opacity-0 pointer-events-none transition-opacity duration-200 group-hover:opacity-100 group-hover:pointer-events-auto">
            <InstanceLogCopyFeedbackBar
              logId={log.id}
              details={log.details as Record<string, unknown> | undefined}
              textToCopy={log.message || ''}
              enableRecordActions
              userPrompt={userPrompt}
              instanceId={log.instance_id}
            />
          </div>
        )}
      </div>}>
      <RobotAnswerBody log={log} />
    </ConversationAnswer>
  )
}
