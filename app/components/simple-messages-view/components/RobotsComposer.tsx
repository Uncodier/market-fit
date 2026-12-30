import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { ComposerTextarea, isComposerSubmitKey } from './ComposerTextarea'
import styles from './composer-toolbar.module.css'

type Props = ComponentPropsWithoutRef<typeof ComposerTextarea> & {
  onSend?: () => void
  formId?: string
  formName?: string
  empty?: boolean
  compact?: boolean
  beforeInput?: ReactNode
  topRight?: ReactNode
  actions?: ReactNode
}

/** One input and submission path. Controllers supply only the actions permitted in their host. */
export const RobotsComposer = forwardRef<HTMLTextAreaElement, Props>(function RobotsComposer({
  onSend, formId, formName, empty, compact, beforeInput, topRight, actions, children, onKeyDown, className, ...input
}, ref) {
  const contents = <div className="relative w-full">
    {beforeInput}
    <ComposerTextarea {...input} ref={ref} className={cn(
      'peer w-full resize-none box-border border focus-visible:outline-none',
      empty ? 'min-h-[148px] rounded-[24px] border-border/70 bg-card/90 px-6 py-5 text-[17px] shadow-lg shadow-black/[0.04] transition-[border-color,box-shadow,background-color] duration-200 placeholder:text-muted-foreground/70 focus-visible:border-primary/30 focus-visible:bg-card focus-visible:ring-4 focus-visible:ring-primary/[0.06] dark:border-white/10 dark:bg-card/75 dark:shadow-black/25'
        : 'min-h-[135px] rounded-2xl border-input bg-background py-4 pl-[27px] pr-[27px] text-base',
      compact && 'px-4 pb-14 text-base', topRight && 'pr-16', className,
    )} onKeyDown={e => {
      onKeyDown?.(e)
      if (onSend && !input.disabled && !e.defaultPrevented && isComposerSubmitKey(e)) {
        e.preventDefault(); e.stopPropagation(); onSend()
      }
    }} />
    {topRight && <div className={cn('absolute z-10 flex', empty ? 'top-[18px] right-[18px]' : 'top-[15px] right-[15px]')}>
      {topRight}
    </div>}
    {(children || actions) && <div className={cn('absolute z-[51] flex items-center justify-end gap-2', styles.toolbar,
      compact ? 'bottom-2 right-2 gap-1' : empty ? 'bottom-[18px] inset-x-[18px]' : 'bottom-[15px] inset-x-[15px]')}>
      {children}
      {actions}
    </div>}
  </div>
  if (!onSend) return contents
  return <form id={formId} name={formName} className="relative w-full" onSubmit={e => {
    if (e.target !== e.currentTarget) return
    e.preventDefault(); e.stopPropagation(); if (!input.disabled) onSend()
  }}>{contents}</form>
})
