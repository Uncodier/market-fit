import type { ReactNode } from 'react'
import { Skeleton } from '@/app/components/ui/skeleton'

const rows = [0, 1, 2, 3]
const bar = (className: string) => <Skeleton className={`${className} max-w-full motion-reduce:animate-none`} />

function Pending({ label, children }: { label: string; children: ReactNode }) {
  return <div role="status" aria-label={label} aria-busy="true">
    <span className="sr-only">{label}</span><div aria-hidden="true">{children}</div>
  </div>
}
function Card({ children }: { children: ReactNode }) {
  return <div className="space-y-4 rounded-xl border bg-card p-5">{children}</div>
}
function Fields() {
  return <div className="grid gap-3 sm:grid-cols-2">
    {rows.map(i => <div key={i} className="space-y-1.5">{bar('h-3 w-24')}{bar('h-10 w-full')}</div>)}
  </div>
}
function Metrics() {
  return <div className="grid grid-cols-2 gap-3 rounded-md bg-muted/40 p-3 sm:grid-cols-4">
    {rows.map(i => <div key={i} className="space-y-2">{bar('h-3 w-20')}{bar('h-5 w-8')}</div>)}
  </div>
}
function TableRows({ directory = false }: { directory?: boolean }) {
  return <div className="overflow-hidden rounded-lg border bg-card">
    {[-1, ...rows].map(i => <div key={i} className={`flex items-center gap-3 border-b px-3 last:border-b-0 ${i === -1 ? directory ? 'h-9 bg-secondary/40' : 'h-9 bg-muted/40' : 'h-14'}`}>
      <div className="min-w-0 flex-1 space-y-2">{bar('h-3 w-24')}{i >= 0 && bar('h-2.5 w-16')}</div>
      <div className="min-w-0 flex-1">{bar('h-4 w-16')}</div>
      <div className="hidden flex-1 sm:block">{bar('h-3 w-20')}</div>
      {directory && <div className="hidden flex-1 lg:block">{bar('h-3 w-20')}</div>}{bar('h-6 w-14')}
    </div>)}
  </div>
}
function Tree() {
  return <Card>{bar('h-5 w-40')}{bar('h-3 w-64')}
    <div className="space-y-2">{['', 'ml-3', 'ml-6', 'ml-3'].map((margin,i) =>
      <div className={`${margin} border-l-2 py-1 pl-3`} key={i}>{bar('h-4 w-24')}</div>)}
    </div>
  </Card>
}
export function ResultsSkeleton({ label, view }: { label: string; view: string }) {
  let content: ReactNode
  switch (view) {
    case 'chart': content = <Tree/>; break
    case 'onboarding': content = <div className="max-w-4xl space-y-5">
      <Card>{bar('h-5 w-48')}{bar('h-3 w-64')}{bar('h-9 w-36')}</Card>
      <Card>{bar('h-5 w-32')}{bar('h-9 w-full')}{bar('h-20 w-full')}</Card>
    </div>; break
    case 'settings': content = <div className="max-w-4xl space-y-5">
      <Card>{bar('h-5 w-32')}<Metrics/></Card><Card>{bar('h-5 w-48')}<Fields/></Card>
    </div>; break
    default: content = <TableRows directory={view === 'directory'}/>
  }
  return <Pending label={label}>{content}</Pending>
}
export function FieldsSkeleton({ label }: { label: string }) {
  return <Pending label={label}><Fields/></Pending>
}
export function CapacitySkeleton({ label }: { label: string }) {
  return <Pending label={label}><Metrics/></Pending>
}
export function ListSkeleton({ label }: { label: string }) {
  return <Pending label={label}><div className="space-y-3">{bar('h-3 w-28')}{bar('h-3 w-36')}{bar('h-3 w-24')}</div></Pending>
}
export function DossierSkeleton({ label = 'Loading employee dossier', route = false, opening = false }: {
  label?: string; route?: boolean; opening?: boolean
}) {
  const content = <Card>{bar('h-5 w-44')}{bar('h-3 w-72')}
    {opening ? <>{bar('h-3 w-48')}{bar('h-3 w-32')}</> : bar('h-9 w-40')}
  </Card>
  return <Pending label={label}>{route ? <>
    <div className="flex h-[var(--workspace-header-height)] items-center border-b bg-card px-4 md:px-8">{bar('h-4 w-28')}</div>
    <div className="mx-auto max-w-4xl p-4 md:p-8">{content}</div>
  </> : content}</Pending>
}
export function PeopleRouteSkeleton({ chart = false, label = 'Loading workforce records' }: { chart?: boolean; label?: string }) {
  return <Pending label={label}><div className="flex min-w-0 flex-col md:flex-row">
    <div className="flex shrink-0 gap-3 border-b p-4 md:w-[250px] md:flex-col md:border-r xl:w-[319px]">
      {bar('h-6 w-24')}{bar('h-6 w-32')}{bar('h-6 w-20')}
    </div>
    <div className="min-w-0 flex-1">
      <div className="flex h-[var(--workspace-header-height)] items-center justify-between gap-3 border-b px-4 lg:px-8">{bar('h-8 w-64')}{bar('h-8 w-24')}</div>
      <div className="space-y-4 px-4 py-5 lg:px-8">{chart ? <Tree/> : <>{bar('h-5 w-44')}{bar('h-3 w-64')}<TableRows/></>}</div>
    </div>
  </div></Pending>
}
