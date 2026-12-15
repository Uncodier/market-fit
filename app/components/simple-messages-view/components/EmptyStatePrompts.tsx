import type { AssistantAction } from '../../screen-assistant/assistant-actions'
import { Button } from '@/app/components/ui/button'
import { MessageSquare } from '@/app/components/ui/icons'

export function EmptyStatePrompts({ actions, onSelectPrompt, disabled }: {
  actions: readonly AssistantAction[]; onSelectPrompt: (prompt: string) => void; disabled: boolean
}) {
  return <div role="group" aria-label="Suggested questions" className="flex flex-wrap justify-center gap-2 px-2 pb-1">
    {actions.map(action => <Button key={action.label} type="button" size="sm" variant="outline" disabled={disabled}
      title={action.detail} onClick={() => onSelectPrompt(action.prompt)} className="gap-2 rounded-xl bg-background/60 text-xs">
      <MessageSquare aria-hidden className="size-4" />{action.label}
    </Button>)}
  </div>
}