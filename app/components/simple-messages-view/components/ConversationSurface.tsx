import type { ReactNode, Ref, UIEventHandler } from 'react'
import { cn } from '@/lib/utils'

/** History scrolls independently of the composer. The controller owns scroll
 * policy (instance pagination/follow-tail or a short, screen-private thread). */
export function ConversationSurface({ children, footer, className, listRef, onScroll, alignShortHistory = false, presentation = 'workspace' }: {
  children: ReactNode
  footer: ReactNode
  className?: string
  listRef?: Ref<HTMLDivElement>
  onScroll?: UIEventHandler<HTMLDivElement>
  alignShortHistory?: boolean
  presentation?: 'workspace' | 'embedded' | 'preview'
}) {
  const scoped = presentation !== 'workspace'
  return <div data-presentation={presentation} className={cn('flex flex-col w-full min-w-0 h-full min-h-0', !className?.includes('absolute') && 'relative', className)}>
    <div ref={listRef} onScroll={onScroll} role={scoped ? 'log' : undefined}
      aria-label={scoped ? (presentation === 'preview' ? 'Demo Robots conversation' : 'Private Robots conversation') : undefined}
      className={cn('block flex-1 min-h-0 overflow-y-auto overflow-x-hidden w-full min-w-0',
        // An auto margin fills unused space but becomes zero once history overflows.
        // Unlike justify-end, this keeps the oldest rows reachable by scrolling up.
        alignShortHistory && 'flex flex-col [&>:first-child]:mt-auto [&>:first-child]:shrink-0',
        scoped ? 'overscroll-contain' : 'overscroll-y-none transition-colors duration-300 ease-in-out')}
      style={{ overflowAnchor: 'none', ...(!scoped && { transform: 'translateZ(0)', backfaceVisibility: 'hidden' }) }}>
      {children}
    </div>
    {footer}
  </div>
}