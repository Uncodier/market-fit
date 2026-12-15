import { useId, type ReactNode } from 'react'
import { BookOpen } from '@/app/components/ui/icons'
import { AssistantShortcuts } from './AssistantShortcuts'
import type { ScreenFaq } from './faq-types'

export function HelpPaneContent({ faq, assistant, hideHeader = false, notice }: {
  faq: ScreenFaq; assistant?: ReactNode; hideHeader?: boolean; notice?: string
}) {
  const id = useId()
  if (assistant) return <div className="relative h-full min-h-0">{assistant}</div>

  const title = `Help with ${faq.title}`
  return <section aria-labelledby={hideHeader ? undefined : id} aria-label={hideHeader ? title : undefined} className="flex h-full min-h-0 flex-col">
    {!hideHeader && <header className="flex min-h-12 shrink-0 items-center gap-2 border-b border-border/60 pl-12 pr-3">
      <BookOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <h2 id={id} className="truncate text-sm font-semibold">{title}</h2>
    </header>}
    {notice && <p className="px-3 pt-3 text-sm text-muted-foreground">{notice}</p>}
    <div className="mt-auto p-3 pb-4"><AssistantShortcuts guide={faq} /></div>
  </section>
}