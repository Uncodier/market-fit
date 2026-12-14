import type { ReactNode } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/app/components/ui/avatar'
import { User } from '@/app/components/ui/icons'
import { cn } from '@/lib/utils'

const body = 'text-sm text-foreground leading-relaxed prose prose-sm max-w-none dark:prose-invert prose-headings:font-medium prose-p:leading-relaxed prose-pre:bg-muted w-full overflow-hidden break-words [word-break:break-word]'

/** Body and accessory slots keep markdown, attachments and workflow controls
 * local to workspace logs; a scoped turn only supplies escaped text. */
export function ConversationUserMessage({ name, avatar, time, compact, isDarkMode, attachments, children }: {
  name?: string | null; avatar?: string | null; time?: string; compact?: boolean
  isDarkMode?: boolean; attachments?: ReactNode; children: ReactNode
}) {
  const label = name || 'User'
  return <div className="flex flex-col w-full min-w-0 items-end group">
    <div className="flex items-center mb-1 gap-2 justify-end">
      {time && <span className="text-xs text-muted-foreground">{time}</span>}
      <span className="text-sm font-medium text-primary">{label}</span>
      <Avatar className="h-7 w-7 border border-primary/20">
        {avatar && <AvatarImage src={avatar} alt={label} />}
        <AvatarFallback className="bg-primary/10 text-primary">
          {name ? name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() : <User className="h-4 w-4" />}
        </AvatarFallback>
      </Avatar>
    </div>
    <div className={cn('w-full min-w-0 overflow-hidden flex justify-end', compact ? 'pr-2' : 'pr-8')}>
      <div className="min-w-0 overflow-hidden">
        <div className={cn(body, 'rounded-lg bg-[#f0f0f5] dark:bg-[#2d2d3d]', compact ? 'mr-2 p-3' : 'mr-12 p-4')}
          style={isDarkMode === undefined ? undefined : { backgroundColor: isDarkMode ? '#2d2d3d' : '#f0f0f5' }}>
          {children}
        </div>
        {attachments}
      </div>
    </div>
  </div>
}

export function ConversationAnswerContent({ compact, children }: { compact?: boolean; children: ReactNode }) {
  return <div className={cn(body, compact ? 'pl-3' : 'pl-8')}>{children}</div>
}

export function ConversationAnswer({ header, compact, children, actions }: {
  header: ReactNode; compact?: boolean; children: ReactNode; actions?: ReactNode
}) {
  return <div className="flex flex-col w-full min-w-0 items-start group">
    <div className="flex items-center mb-1 gap-2 w-full">{header}</div>
    <ConversationAnswerContent compact={compact}>{children}</ConversationAnswerContent>
    {actions}
  </div>
}