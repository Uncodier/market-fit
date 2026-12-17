'use client'

import { Fragment, type ComponentProps, type ReactNode, type Ref, type UIEventHandler } from 'react'
import { AssistantShortcuts } from '../screen-assistant/AssistantShortcuts'
import { ConversationSurface } from './components/ConversationSurface'
import { ConversationAnswer, ConversationUserMessage } from './components/ConversationMessages'
import { FloatingComposer } from './components/FloatingComposer'
import { JumpToLatest } from './components/JumpToLatest'
import { ThinkingIndicator } from './components/ThinkingIndicator'
import { ChevronRight } from '@/app/components/ui/icons'
import { cn } from '@/lib/utils'

export type ConversationRow = { id: string; content: ReactNode; before?: ReactNode } & (
  | { kind?: 'custom' }
  | { kind: 'user'; name?: string | null; avatar?: string | null; time?: string; isDarkMode?: boolean; compact?: boolean }
  | { kind: 'answer'; detail?: ReactNode; compact?: boolean }
)

function MessageRow({ row }: { row: ConversationRow }) {
  if (row.kind === 'user') return <ConversationUserMessage name={row.name} avatar={row.avatar} time={row.time}
    compact={row.compact} isDarkMode={row.isDarkMode}>{row.content}</ConversationUserMessage>
  if (row.kind === 'answer') return <ConversationAnswer compact={row.compact} header={<span className="text-sm font-medium text-primary">Robots</span>}>
    {row.content}{row.detail}
  </ConversationAnswer>
  return row.content
}
export type SimpleMessagesViewProps = {
  presentation?: 'workspace' | 'embedded' | 'preview'; pane?: boolean; className?: string
  rows: readonly ConversationRow[]; beforeRows?: ReactNode; afterRows?: ReactNode; thinkingLabel?: string
  empty: boolean; hasTopHeaderSpace?: boolean; expanded?: boolean
  historyKey?: string; listRef?: Ref<HTMLDivElement>; onScroll?: UIEventHandler<HTMLDivElement>; endRef?: Ref<HTMLDivElement>
  composerRef: Ref<HTMLDivElement>; bottomPadding: number; latest?: { visible: boolean; onClick: () => void }
  shortcuts?: ComponentProps<typeof AssistantShortcuts>; beforeInput?: ReactNode; input: ReactNode; afterInput?: ReactNode; extra?: ReactNode
}

/** One native Robots timeline and composer dock. Its data source supplies rows,
 * permitted controls and callbacks; this view never opens a log or sends a request. */
export function SimpleMessagesView({ presentation = 'workspace', pane = false, className, rows, beforeRows, afterRows,
  thinkingLabel, empty, hasTopHeaderSpace, expanded, historyKey, listRef, onScroll, endRef, composerRef, bottomPadding,
  latest, shortcuts, beforeInput, input, afterInput, extra }: SimpleMessagesViewProps) {
  const centered = empty && !pane
  const clearance = centered ? 0 : bottomPadding
  const footer = <FloatingComposer contentRef={composerRef} pane={pane} centered={centered}
    hasTopHeaderSpace={hasTopHeaderSpace} expanded={expanded} hasShortcuts={empty && !!(shortcuts?.actions?.length || shortcuts?.guide?.entries.length)}>
    {pane && shortcuts && <AssistantShortcuts {...shortcuts} compact={!empty} />}
    {!empty && latest && <div className={cn('flex w-full shrink-0 justify-center', !latest.visible && 'invisible opacity-0 pointer-events-none')}
      aria-hidden={!latest.visible}><JumpToLatest visible={latest.visible} onClick={latest.onClick} /></div>}
    {beforeInput}
    {input}
    {afterInput}
  </FloatingComposer>

  return <><ConversationSurface presentation={presentation} className={className} historyKey={historyKey} listRef={listRef} onScroll={onScroll}
    alignShortHistory={pane && !empty} footer={footer}>
    <div className={cn('mx-auto w-full min-w-0 max-w-4xl px-4', pane && 'pt-[var(--workspace-header-height,64px)]')}>
      {!pane && <div className={cn('h-[calc(var(--topbar-height)+var(--workspace-header-height))] shrink-0', !hasTopHeaderSpace && 'hidden lg:block')} aria-hidden />}
      <div className={cn('space-y-6 pb-6', pane ? 'pt-3' : 'pt-6')}>
        {beforeRows}
        {rows.map(row => <Fragment key={row.id}>
          {row.before}<div data-timeline-item-id={row.id}><MessageRow row={row} /></div>
        </Fragment>)}
        {thinkingLabel && <div className="w-full min-w-0 overflow-hidden">
          <div className="w-full min-w-[min(100%,450px)] overflow-hidden max-w-[calc(100%-80px)] lg:max-w-3xl">
            <div className="flex items-center gap-2 py-1 text-left text-xs text-muted-foreground">
              <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 opacity-0" /><ThinkingIndicator label={thinkingLabel} />
            </div>
          </div>
        </div>}
        {afterRows}
        {endRef && <><div className="pb-2" aria-hidden /><div ref={endRef} /></>}
      </div>
      <div aria-hidden className="w-full shrink-0 pointer-events-none opacity-0" style={{ height: clearance, minHeight: clearance }} />
    </div>
  </ConversationSurface>
    {pane && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[var(--workspace-header-height,64px)] bg-background/80 backdrop-blur" />}
    {extra}</>
}