import type { ReactNode, Ref, UIEventHandler } from 'react'
import { cn } from '@/lib/utils'

/** History scrolls independently of the composer. The controller owns scroll
 * policy (instance pagination/follow-tail or a short, screen-private thread). */
export function ConversationSurface({ children, footer, className, listRef, onScroll, presentation = 'workspace' }: {
  children: ReactNode
  footer: ReactNode
  className?: string
  listRef?: Ref<HTMLDivElement>
  onScroll?: UIEventHandler<HTMLDivElement>
  presentation?: 'workspace' | 'embedded' | 'preview'
}) {
  const scoped = presentation !== 'workspace'
  return <div data-presentation={presentation} className={cn('flex flex-col w-full min-w-0 h-full min-h-0', !className?.includes('absolute') && 'relative', className)}>
    <div ref={listRef} onScroll={onScroll} role={scoped ? 'log' : undefined}
      aria-label={scoped ? (presentation === 'preview' ? 'Demo Robots conversation' : 'Private Robots conversation') : undefined}
      className={cn('block flex-1 min-h-0 overflow-y-auto overflow-x-hidden w-full min-w-0',
        scoped ? 'space-y-4 overscroll-contain p-3 text-sm' : 'overscroll-y-none transition-colors duration-300 ease-in-out')}
      style={scoped ? undefined : { transform: 'translateZ(0)', backfaceVisibility: 'hidden', overflowAnchor: 'none' }}>
      {children}
    </div>
    {footer}
  </div>
}