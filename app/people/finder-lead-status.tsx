import Link from 'next/link'
import { StatusDot } from '@/app/components/documents/document-list'
import { useLocalization } from '@/app/context/LocalizationContext'
import { LEAD_STATUSES } from '@/app/leads/types'
import { useBusinessCopy } from './business-copy'
import type { LeadSummary } from './use-finder-lead-summaries'

export function FinderLeadStatus({ summary, person = false }: { summary?: LeadSummary; person?: boolean }) {
  const { t } = useLocalization()
  const copy = useBusinessCopy()
  if (!summary) return null
  const direct = person ? summary.person : summary.business
  const contacts = person ? [] : summary.contact
  if (!direct.length && !contacts.length) return null

  function statuses(entries: LeadSummary['person']) {
    const total = entries.reduce((sum, item) => sum + item.amount, 0)
    return entries.map(({ status, amount, lead }) => {
      const key = amount === 1 ? `chat.leadStatus.${status}` : `leads.tabs.${status === 'not_qualified' ? 'notQualified' : status}`
      const text = t(key)
      const label = text && text !== key ? text : LEAD_STATUSES.find(item => item.id === status)?.name ?? status
      const badge = <StatusDot chip status={status} label={total > 1 ? `${amount} ${label}` : label} />
      return lead ? <Link key={status} className="max-w-full hover:underline" title={copy.view} href={`/leads/${lead}`}>{badge}</Link>
        : <span key={status} className="max-w-full">{badge}</span>
    })
  }
  const count = contacts.reduce((sum, item) => sum + item.amount, 0)
  return <div className="mt-1 space-y-1 text-xs text-muted-foreground">
    {!!direct.length && <div className="flex flex-wrap items-center gap-1">
      {!person && <span>{copy.direct}</span>}{statuses(direct)}
    </div>}
    {!!count && <div className="flex flex-wrap items-center gap-1">
      <span>{count} {count === 1 ? copy.contact : copy.contacts}</span>{statuses(contacts)}
    </div>}
  </div>
}

export function LeadStatusWarning({ retry }: { retry: () => void }) {
  const copy = useBusinessCopy()
  return <div className="px-4 py-2 text-xs text-muted-foreground" role="status">
    {copy.unavailable}. <button type="button" className="underline" onClick={retry}>{copy.retry}</button>
  </div>
}