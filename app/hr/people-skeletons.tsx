import type { ReactNode } from 'react'
import { Skeleton } from '@/app/components/ui/skeleton'
import { Pending } from '@/app/components/skeletons/collection-loading'
import styles from '@/app/organization-chart/reporting-chart.module.css'

const rows = [0, 1, 2, 3]
const bar = (className: string) => <Skeleton className={`${className} max-w-full motion-reduce:animate-none`} />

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
      <div className="min-w-0 flex-1 space-y-2">{bar(i % 2 ? 'h-3 w-24' : 'h-3 w-32')}{i >= 0 && bar('h-2.5 w-16')}</div>
      <div className="min-w-0 flex-1">{bar(i < 0 ? 'h-3 w-12' : directory ? 'h-4 w-16' : 'h-5 w-16 rounded-full')}</div>
      <div className="hidden flex-1 sm:block">{bar('h-3 w-20')}</div>
      {directory && <div className="hidden flex-1 lg:block">{bar('h-3 w-20')}</div>}
      <div className="w-20 sm:flex-1">{bar(i < 0 ? 'h-3 w-14' : 'h-8 w-20 rounded-full')}</div>
    </div>)}
  </div>
}
function Tree() {
  const person = <div className={`${styles.person} rounded-xl border bg-card p-3`}>
    <div className="flex gap-2.5">{bar('size-9 shrink-0 rounded-lg')}
      <div className="min-w-0 space-y-2">{bar('h-4 w-24')}{bar('h-3 w-16')}</div>
    </div>
    {bar('mt-2 h-5 w-20')}
  </div>
  return <div className={`${styles.chart} overflow-hidden rounded-xl border bg-card`}>
    <div className="flex items-center gap-3 p-5">{bar('size-10 shrink-0 rounded-xl')}
      <div className="min-w-0 space-y-2">{bar('h-5 w-40')}{bar('h-3 w-64')}</div>
    </div>
    <div className={`${styles.canvas} border-t px-3 py-6 sm:px-6 sm:py-8`}>
      <div className={styles.forest}><div className={styles.node}>{person}
        <div className={styles.reports}>{[0,1].map(i => <div key={i} className={styles.node}>{person}</div>)}</div>
      </div></div>
    </div>
  </div>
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
  return <Pending label={label}><div className="flex min-h-[calc(100dvh-var(--topbar-height,64px))] min-w-0 flex-col md:flex-row">
    <div className="shrink-0 border-b bg-card p-3 md:w-[250px] md:border-b-0 md:border-r md:p-4 xl:w-[319px]">
      {bar('mb-3 ml-2 hidden h-3 w-24 md:block')}
      {chart && bar('h-10 w-full md:hidden')}
      <div className={`${chart ? 'hidden md:flex' : 'flex'} flex-wrap gap-1 md:flex-col`}>
        {['w-12', 'w-28', 'w-20'].map((width, i) => <div key={width} className={`flex h-8 items-center gap-2 rounded-md px-2 ${i ? '' : 'bg-secondary/60'}`}>
          {bar(chart ? 'size-4' : 'size-6')}{bar(`h-3 ${width}`)}
        </div>)}
      </div>
    </div>
    <div className="min-w-0 flex-1">
      <div className="flex h-[var(--workspace-header-height,64px)] items-center gap-3 border-b px-4 lg:px-8">
        {bar('hidden size-8 shrink-0 md:block')}{bar('h-9 w-80 rounded-full')}{bar('ml-auto h-9 w-36')}
        {chart && bar('hidden h-9 w-20 sm:block')}
      </div>
      <div className="space-y-4 px-4 py-5 lg:px-8">{chart ? <Tree/> : <>
        <div className="space-y-2 py-0.5">{bar('h-5 w-44')}{bar('h-4 w-96')}</div><TableRows/>
      </>}</div>
    </div>
  </div></Pending>
}
