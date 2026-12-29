import type { ReactNode } from 'react'
import { Skeleton } from '@/app/components/ui/skeleton'
import { Card, CardContent, CardHeader } from '@/app/components/ui/card'
import { reportBody, reportCanvas } from '@/app/finance/components/report-layout'

function CardShape({ children }: { children: ReactNode }) {
  return <Card aria-hidden="true" className="min-w-0 border-border/50 shadow-sm">
    <CardHeader className="border-b bg-muted/10 px-4 pb-4 sm:px-6"><Skeleton className="h-6 w-56 max-w-full"/><Skeleton className="h-4 w-3/4"/></CardHeader>
    <CardContent className="space-y-3 p-4 sm:px-6">{children}</CardContent>
  </Card>
}
function Action() { return <Skeleton className="h-10 w-40 max-w-full rounded-full"/> }
function FieldShape() {
  return <div className="grid gap-1"><Skeleton className="h-4 w-24"/><Skeleton className="h-10 w-44 max-w-full"/></div>
}
function LedgerRows({ count }: { count:number }) {
  return <div className="divide-y">{Array.from({length:count},(_,i)=><div className="flex justify-between gap-4 py-2" key={i}>
    <Skeleton className="h-4 w-2/5"/><Skeleton className="h-4 w-1/4"/>
  </div>)}</div>
}
export function PayrollPanelSkeleton({ view, label = 'Loading payroll…' }: {
  view: 'runs' | 'accounting' | 'settings' | 'ledger'; label?: string
}) {
  if (view === 'runs') return <RunDetailSkeleton label={label}/>
  return <div role="status" aria-busy="true" aria-label={label} className="grid min-w-0 gap-5 motion-reduce:[&_.animate-pulse]:animate-none">
    {view === 'accounting' && <CardShape><div className="grid gap-5 sm:grid-cols-2"><FieldShape/><div className="space-y-2"><Skeleton className="h-4 w-24"/><Skeleton className="h-6 w-1/2"/></div></div><Action/></CardShape>}
    {view === 'settings' && <><CardShape><LedgerRows count={2}/></CardShape><CardShape><Action/></CardShape></>}
    {view === 'ledger' && <><CardShape><LedgerRows count={6}/></CardShape><CardShape><Skeleton className="h-5 w-1/2"/></CardShape></>}
  </div>
}
export function PayrollRowsSkeleton({ label }: { label: string }) {
  return <div role="status" aria-label={label} aria-busy="true" className="grid gap-3 py-2 motion-reduce:[&_.animate-pulse]:animate-none">
    {['w-4/5','w-3/4','w-5/6'].map(w => <Skeleton aria-hidden="true" key={w} className={`h-5 ${w}`}/>)}
  </div>
}
export function RunDetailSkeleton({ label }: { label: string }) {
  return <section role="status" aria-label={label} aria-busy="true" className="grid min-w-0 grid-cols-1 gap-4 motion-reduce:[&_.animate-pulse]:animate-none">
    <header className="flex justify-between gap-3"><div className="grid w-2/3 grid-cols-1 gap-1"><Skeleton className="h-5 w-64 max-w-full"/><Skeleton className="h-4 w-80 max-w-full"/></div><Skeleton className="h-5 w-16"/></header>
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3">{[0,1,2].map(i => <div key={i} className="grid min-h-[104px] grid-cols-1 gap-2 rounded-xl border px-4 py-3">
      <Skeleton className="h-5 w-24 max-w-full"/><Skeleton className="h-8 w-32 max-w-full"/><Skeleton className="h-4 w-24 max-w-full"/>
    </div>)}</div>
    <CardShape><LedgerRows count={3}/><Skeleton className="h-9 w-full"/><LedgerRows count={2}/><Skeleton className="h-9 w-full"/></CardShape>
    <CardShape><LedgerRows count={3}/></CardShape>
  </section>
}
export function PayrollRunsSkeleton({ label }: { label?: string }) {
  return <>
    <div className="flex h-[var(--workspace-header-height,64px)] items-center border-b px-4 lg:px-8" aria-hidden="true">
      <Skeleton className="h-9 w-56 rounded-full motion-reduce:animate-none"/>
    </div>
    <div className={reportBody}><PayrollPanelSkeleton view="runs" label={label}/></div>
  </>
}
export function PayrollRouteSkeleton({ view, label }: { view: 'runs' | 'accounting'; label?: string }) {
  return <main className={reportCanvas}>
    {view === 'runs' ? <PayrollRunsSkeleton label={label}/> : <div className={reportBody}><PayrollPanelSkeleton view={view} label={label}/></div>}
  </main>
}
