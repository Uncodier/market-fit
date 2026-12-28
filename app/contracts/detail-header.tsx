'use client'

import { useEffect, type ReactNode } from 'react'
import { EntityAvatar } from '@/app/components/documents/document-list'
import { ProgressiveStatusBar } from '@/app/components/ui/progressive-status-bar'
import { ResponsiveTabsList, type TabItem } from '@/app/components/ui/responsive-tabs-list'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { amount, type ContractDetail } from './model'

const stages = ['draft', 'review', 'sent', 'waiting', 'signed'] as const
const outcomes = ['changes', 'declined', 'voided', 'expired', 'closed'] as const
const labels = {
  draft: 'Draft', review: 'Review', sent: 'Sent', waiting: 'Signing', signed: 'Signed',
  changes: 'Changes requested', declined: 'Declined', voided: 'Voided', expired: 'Expired', closed: 'Stopped',
}
const styles = {
  draft: 'bg-muted', review: 'bg-blue-500', sent: 'bg-blue-500', waiting: 'bg-amber-500', signed: 'bg-emerald-500',
  changes: 'bg-amber-500/15', declined: 'bg-red-500/15', voided: 'bg-red-500/15', expired: 'bg-muted', closed: 'bg-muted',
}

export function ContractToolbar({ row, active, onChange, canReview }: {
  row: ContractDetail; active: string; onChange: (tab: string) => void; canReview: boolean
}) {
  const state = row.progress?.state ?? row.status
  const current = [...stages, ...outcomes].find(stage => stage === state) ?? row.status
  const tabs: TabItem[] = [
    { value: 'overview', label: 'Overview' },
    { value: 'document', label: 'Document' },
    ...(canReview ? [{ value: 'signing', label: row.progress ? 'Signing' : 'Review & send' }] : []),
    { value: 'recipients', label: 'Recipients' },
    ...(row.terms ? [{ value: 'billing', label: 'Billing' }] : []),
  ]
  return <StickyHeader>
    <div className="flex w-full min-w-0 items-center justify-between gap-4">
      <ResponsiveTabsList tabs={tabs} activeTab={active} onTabChange={onChange} aria-label="Contract sections"
        containerClassName="flex-1" className="w-auto max-w-full flex-1"/>
      <div className="flex max-w-[48%] shrink-0 items-center overflow-x-auto" role="group" aria-label="Signing progress">
        <ProgressiveStatusBar current={current} forwardPath={stages} outcomes={outcomes.filter(s => s === current)}
          styles={styles} labels={labels} disabled/>
      </div>
    </div>
  </StickyHeader>
}

export function ContractIdentity({ row, children }: { row: ContractDetail; children: ReactNode }) {
  useEffect(() => {
    const previous = document.title
    document.title = `${row.title} | Contracts`
    const path = `/contracts/${row.id}`
    window.dispatchEvent(new CustomEvent('breadcrumb:update', { detail: { title: row.title, path, section: 'contracts' } }))
    return () => {
      document.title = previous
      window.dispatchEvent(new CustomEvent('breadcrumb:update', { detail: { title: null, path: null, section: 'contracts' } }))
    }
  }, [row.id, row.title])

  return <header className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
    <div className="flex min-w-0 items-start gap-3">
      <EntityAvatar name={row.title} className="h-11 w-11 text-sm"/>
      <div className="min-w-0">
        <h1 className="truncate text-xl font-semibold leading-tight" title={row.title}>{row.title}</h1>
        <p className="mt-0.5 truncate text-sm text-muted-foreground">{row.customer} · {amount(row.terms)}{row.subscription_id && ' per cycle'}</p>
        <p className="mt-1 text-xs text-muted-foreground/80">Revision {row.revision} · Created {new Date(row.created_at).toLocaleDateString()} · Updated {new Date(row.updated_at).toLocaleDateString()}</p>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-1 lg:max-w-[55%] lg:shrink-0 lg:justify-end">{children}</div>
  </header>
}