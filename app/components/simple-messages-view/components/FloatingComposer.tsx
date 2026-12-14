import type { ReactNode, Ref } from 'react'
import { cn } from '@/lib/utils'

/** One floating surface for Robots and its assistant panes. Only standalone Robots centers an empty conversation. */
export function FloatingComposer({ children, contentRef, pane, centered, hasTopHeaderSpace, expanded, hasShortcuts }: {
  children: ReactNode; contentRef: Ref<HTMLDivElement>; pane?: boolean; centered?: boolean; hasTopHeaderSpace?: boolean; expanded?: boolean; hasShortcuts?: boolean
}) {
  return <div className={cn('absolute inset-x-0 bottom-0 z-20 flex w-full min-w-0 flex-col items-center pointer-events-none chat-input-container !bg-transparent',
    centered ? cn('justify-center', hasTopHeaderSpace
      ? 'top-[calc(var(--topbar-height)+var(--workspace-header-height))] pb-[calc(var(--topbar-height)+23px)]'
      : 'top-0 pb-12 lg:top-[calc(var(--topbar-height)+var(--workspace-header-height))] lg:pb-[calc(var(--topbar-height)+23px)]')
      : 'top-auto justify-end pb-[15px]',
    pane && '!px-3 pb-[max(15px,env(safe-area-inset-bottom))]', pane && (hasShortcuts ? 'max-h-full' : 'max-h-[80%]'))}>
    <div aria-hidden className={cn('absolute inset-x-0 bottom-0 pointer-events-none bg-gradient-to-t from-background via-background/90 to-transparent transition-opacity duration-500',
      centered ? 'opacity-0' : 'opacity-100', expanded ? 'h-64' : 'h-32')} />
    <div ref={contentRef} className={cn('relative z-10 mx-auto flex w-full min-w-0 max-w-[800px] flex-col pointer-events-auto',
      centered ? 'gap-3' : 'gap-2', pane && 'min-h-0 overflow-y-auto overscroll-contain px-1 py-1')}>
      {children}
    </div>
  </div>
}