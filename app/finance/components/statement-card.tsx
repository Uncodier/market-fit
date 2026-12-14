import type { ReactNode } from 'react'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/app/components/ui/card'
import { cn } from '@/lib/utils'

export function FinanceStatementCard({ id, title, description, action, className, contentClassName, children }: {
  title: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode
  id?: string; className?: string; contentClassName?: string
}) {
  return <Card id={id} className={cn('min-w-0 border-border/50 shadow-sm', className)}>
    <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0 rounded-t-lg border-b bg-muted/10 px-4 pb-4 sm:px-6">
      <div className="min-w-0 space-y-1.5"><CardTitle className="text-lg">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}</div>
      {action}
    </CardHeader>
    <CardContent className={cn('min-w-0 p-0', contentClassName)}>{children}</CardContent>
  </Card>
}

export function FinanceStatementTotal({ label, value, emphasis = true }: { label: ReactNode; value: ReactNode; emphasis?: boolean }) {
  return <div className={cn('flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-4 sm:px-6', emphasis ? 'bg-primary/5 font-bold' : 'bg-muted/10 font-semibold')}>
    <span className={emphasis ? 'text-lg' : 'text-sm'}>{label}</span>
    <span className={cn('ms-auto break-words text-right font-mono tabular-nums', emphasis ? 'text-xl' : 'text-base')}>{value}</span>
  </div>
}