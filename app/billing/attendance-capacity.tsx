"use client"

import { useRef, useState } from "react"
import useSWR from "swr"
import { z } from "zod"
import { createClient } from "@/lib/supabase/client"
import { NavigationLink } from "@/app/components/navigation/NavigationLink"
import { Skeleton } from "@/app/components/ui/skeleton"
import { Button } from "@/app/components/ui/button"
import { AddonQuantity } from "@/app/components/billing/addon-quantity"
import { SectionCard, SectionCardContent, SectionCardFooter, SectionCardHeader } from "@/app/components/ui/section-card"
import { useLocalization } from "@/app/context/LocalizationContext"
import { changeEmployee } from "@/app/hr/people-actions"
import { capacitySchema } from "@/app/hr/people-contract"

const maxAdditional = 1_000_000
const measurement = capacitySchema.extend({ id: z.string().uuid(), measuredAt: z.string().datetime({ offset: true }) })

async function readUsage(siteId: string) {
  const db = createClient()
  const [summary, waiting] = await Promise.all([
    db.rpc('attendance_capacity_summary', { p_site_id: siteId }),
    db.from('attendance_employees').select('id', { count: 'exact', head: true })
      .eq('site_id', siteId).eq('enrollment_state', 'pending').eq('pending_reason', 'capacity'),
  ])
  if (summary.error || waiting.error || waiting.count == null) throw new Error('Unavailable')
  return { ...capacitySchema.parse(summary.data), pending: waiting.count }
}

export function AttendanceCapacity({ siteId, actorId }: { siteId: string; actorId: string }) {
  const { t, locale } = useLocalization()
  const requestId = useRef<string | null>(null)
  const [target, setTarget] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState('')
  const { data, error, mutate } = useSWR(['attendance-billing', actorId, siteId], () => readUsage(siteId), { shouldRetryOnError: false })

  const authorized = data?.authorizedAdditional ?? 0
  const capacity = (data?.included ?? 0) + authorized
  const missing = data ? Math.max(0, data.active + data.pending - capacity) : 0
  const required = data ? Math.max(0, data.active + data.pending - data.included) : 0
  const selected = target ?? (authorized + missing)
  const changed = selected !== authorized
  const valid = selected >= required && selected <= maxAdditional
  const usage = data?.active ? Math.min(100, data.active / Math.max(1, capacity) * 100) : 0
  const label = t('billing.attendance.employees')

  async function save() {
    if (!valid || !changed || saving) return
    setSaving(true)
    setNote('')
    try {
      await changeEmployee({ site: siteId, actor: actorId }, { kind: 'capacity', additional: selected })
      const refreshed = await mutate()
      if (refreshed?.authorizedAdditional !== selected) throw new Error('Unconfirmed capacity')
      setTarget(null)
      setNote(t('billing.attendance.saved'))
    } catch {
      setNote(t('billing.attendance.failed'))
    } finally {
      setSaving(false)
    }
  }

  async function recordUsage() {
    setSaving(true)
    setNote('')
    try {
      requestId.current ??= crypto.randomUUID()
      const result = await createClient().rpc('attendance_measure_billing', {
        p_site_id: siteId, p_request_id: requestId.current,
      })
      if (result.error) throw new Error('Unavailable')
      const snapshot = measurement.parse(result.data)
      setNote(t('billing.attendance.recorded', {
        id: snapshot.id, count: snapshot.additional, date: new Date(snapshot.measuredAt).toLocaleString(locale),
      }))
      requestId.current = null
    } catch {
      setNote(t('billing.attendance.retry'))
    } finally {
      setSaving(false)
    }
  }

  return <SectionCard>
    <SectionCardHeader title={t('billing.attendance.title')} description={t('billing.attendance.rate')} />
    <SectionCardContent className="text-sm">
      {error ? <p role="alert">{t('workforce.hr.controls.unavailable')}</p> : !data ? (
        <div role="status" aria-label={t('workforce.hr.controls.loading')} aria-busy="true" className="grid gap-2">
          <Skeleton className="h-4 w-2/3" /><Skeleton className="h-8 w-full" />
        </div>
      ) : <>
        <div className="flex items-center justify-between gap-4 rounded-lg border px-4 py-3">
          <div>
            <h4 className="mb-1 font-medium">{label}</h4>
            <p className="text-muted-foreground">{t('billing.attendance.usage', { active: data.active, total: capacity, included: data.included })}</p>
          </div>
          <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={usage}
            className="h-2 w-20 shrink-0 overflow-hidden rounded-full bg-muted sm:w-[120px]">
            <div className={data.active > capacity ? 'h-full bg-red-500' : 'h-full bg-primary'} style={{ width: `${usage}%` }} />
          </div>
        </div>
        {missing > 0 ? <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-destructive">
          {t('billing.attendance.missing', { pending: data.pending, missing })}
        </p> : data.pending > 0 && <p>{t('billing.attendance.retryEnrollment')}</p>}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-base font-medium">{t('billing.attendance.current', { count: authorized })}</p>
            {data.additional > 0 && <p className="text-muted-foreground">{t('billing.attendance.estimate', { amount: data.additional })}</p>}
          </div>
          <AddonQuantity value={selected} min={required} max={maxAdditional} disabled={saving}
            removeLabel={t('billing.attendance.remove')} addLabel={t('billing.attendance.add')}
            countLabel={t('workforce.hr.controls.authorizedAdditional')}
            onChange={value => { setTarget(Math.max(required, value)); setNote('') }} />
        </div>
        {changed && <div className="space-y-2 rounded-lg bg-muted/40 p-3" role="status">
          <p className="font-medium">{t('billing.attendance.preview', { total: data.included + selected, amount: selected })}</p>
          <p id="employee-change-notice" className="text-muted-foreground">{t('workforce.hr.controls.capacityHint')}</p>
        </div>}
        <details className="text-muted-foreground">
          <summary className="cursor-pointer">{t('billing.attendance.details')}</summary>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <NavigationLink className="underline" href="/organization-chart?tab=pending">{t('billing.attendance.manage')}</NavigationLink>
            <Button type="button" variant="outline" size="sm" className="max-w-full whitespace-normal" disabled={saving} onClick={recordUsage}>
              {t('billing.attendance.record')}
            </Button>
          </div>
        </details>
        {note && <p role="status" className="break-words">{note}</p>}
      </>}
    </SectionCardContent>
    {data && !error && changed && <SectionCardFooter className="flex-wrap" data-testid="employee-addons-footer">
      <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => { setTarget(authorized); setNote('') }}>
        {t('billing.actions.cancel')}
      </Button>
      <Button type="button" size="sm" aria-describedby="employee-change-notice" disabled={saving || !valid} onClick={save}>
        {t('billing.addons.confirm')}
      </Button>
    </SectionCardFooter>}
  </SectionCard>
}