import type { ComponentProps } from 'react'
import { Button } from '@/app/components/ui/button'
import { AlertDialogContent } from '@/app/components/ui/alert-dialog'
import { DialogContent } from '@/app/components/ui/dialog'
import { PopoverContent } from '@/app/components/ui/popover'
import { cn } from '@/lib/utils'
import css from './canvas-overlay.module.css'

export function CanvasDialogContent({ className, onKeyDown, ...props }: ComponentProps<typeof DialogContent>) {
  return <DialogContent size="sm" className={cn(css.surface, css.modal, className)}
    onKeyDown={e=>{e.stopPropagation(); onKeyDown?.(e)}} {...props} />
}

export function CanvasPopoverContent({ className, onKeyDown, ...props }: ComponentProps<typeof PopoverContent>) {
  return <PopoverContent className={cn(css.surface, css.floating, className)} collisionPadding={12}
    onKeyDown={e=>{e.stopPropagation(); onKeyDown?.(e)}} {...props} />
}

export function CanvasAlertDialogContent({ className, onKeyDown, ...props }: ComponentProps<typeof AlertDialogContent>) {
  return <AlertDialogContent size="sm" className={cn(css.surface, css.modal, css.alert, className)}
    onKeyDown={e=>{e.stopPropagation(); onKeyDown?.(e)}} {...props} />
}

export function CanvasOverlayButton({ className, variant='outline', ...props }: ComponentProps<typeof Button>) {
  return <Button size="sm" variant={variant} className={cn(css.action, className)} {...props} />
}