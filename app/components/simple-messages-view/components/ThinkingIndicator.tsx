import { Brain, Loader } from '@/app/components/ui/icons'

export function ThinkingIndicator({ label = 'Thinking' }: { label?: string }) {
  return <span className="inline-flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
    <Brain aria-hidden className="h-3.5 w-3.5 shrink-0" />
    <span className="font-medium truncate">{label}</span>
    <Loader aria-hidden className="h-3.5 w-3.5 shrink-0 animate-spin" />
  </span>
}