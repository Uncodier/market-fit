import type { ReactNode } from 'react'
import { Button, type ButtonProps } from '@/app/components/ui/button'
import { cn } from '@/lib/utils'

export const sidebarFilterRowStyle = { height: '31.5px', fontSize: '11.3px' }

type SidebarFilterRowProps = Pick<ButtonProps, 'onClick' | 'className' | 'style' | 'aria-pressed'> & {
  selected: boolean
  label: string
  icon: ReactNode
  trailing?: ReactNode
}

export function SidebarFilterRow({ selected, label, icon, trailing, className, style, ...props }: SidebarFilterRowProps) {
  return (
    <Button
      type="button"
      variant={selected ? 'secondary' : 'ghost'}
      className={cn('w-full min-w-0 max-w-full justify-start pl-2', className)}
      style={{ ...sidebarFilterRowStyle, ...style }}
      title={label}
      aria-label={trailing ? label : undefined}
      {...props}
    >
      <span aria-hidden="true" className="mr-[6.5px] flex size-3.5 shrink-0 items-center justify-center text-muted-foreground">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      {trailing}
    </Button>
  )
}