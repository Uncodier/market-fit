'use client'

import { useId, useState } from 'react'
import { ConfirmAction } from '../components/confirm-action'
import useSWR from 'swr'
import { useLocalization } from '@/app/context/LocalizationContext'
import { AttendancePolicySkeleton } from '../components/attendance-skeletons'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Label } from '@/app/components/ui/label'
import { NativeSelect } from '@/app/components/ui/native-select'
import { SectionCardContent, SectionCardFooter } from '@/app/components/ui/section-card'
import { getWorkforceRule, saveWorkforceRule } from './actions'

type Props = { siteId: string; locationId: string | null; actorId: string }
const policy = 'attendance.settings.policy.'

function RuleEditor({ siteId, locationId, actorId, department }: Props & { department: string | null }) {
  const { t } = useLocalization()
  const id = useId()
  const scope = { siteId, branchId: locationId, department }
  const current = useSWR(['workforce-rule', actorId, siteId, locationId, department], () => getWorkforceRule(scope))
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const data = current.data

  async function save(form: FormData | null) {
    if (busy || !data) return
    setBusy(true)
    try {
      const saved = await saveWorkforceRule({ ...scope, id: data.id, entry: form?.get('entry') ?? null, exit: form?.get('exit') ?? null })
      await current.mutate(saved, false); setNotice('saved')
    } catch { setNotice('saveFailed'); await current.mutate().catch(() => undefined) }
    finally { setBusy(false) }
  }

  if (current.error) return <>
    <SectionCardContent><p role="alert" className="text-sm">{t(policy + 'readFailed')}</p></SectionCardContent>
    <SectionCardFooter><Button type="button" size="sm" variant="outline" onClick={() => void current.mutate()}>{t('common.retry')}</Button></SectionCardFooter>
  </>
  if (!data) return <AttendancePolicySkeleton label={t(policy + 'loading')} />
  return <form key={data.id ?? 'default'} onSubmit={event => { event.preventDefault(); void save(new FormData(event.currentTarget)) }}>
    <SectionCardContent className="grid gap-4 space-y-0 md:grid-cols-2">
      <p className="text-sm text-muted-foreground md:col-span-2">{t(policy + (data.entry ? 'explicit' : 'inherited'))}</p>
      {([['entry', data.entry ?? 'assigned', ['assigned','base']], ['exit', data.exit ?? 'same', ['same','rotating','remote']]] as const).map(([name, value, options]) =>
        <div className="min-w-0 space-y-2" key={name}>
          <Label htmlFor={`${id}-${name}`}>{t(policy + name)}</Label>
          <NativeSelect id={`${id}-${name}`} className="border-input bg-background text-foreground" name={name} defaultValue={value}>
            {options.map(option => <option key={option} value={option}>{t(policy + option)}</option>)}
          </NativeSelect>
        </div>)}
      {notice && <p role="status" className="text-sm md:col-span-2">{t(policy + notice)}</p>}
    </SectionCardContent>
    <SectionCardFooter className="flex-wrap">
      <ConfirmAction key={data.id} destructive label={t(policy + 'remove')} description={t(policy + 'removeConfirm', {scope: locationId || department || t(policy + 'site')})} onConfirm={() => save(null)}
        trigger={<Button variant="outline" size="sm" type="button" disabled={busy || !data.entry}>{t(policy + 'remove')}</Button>} />
      <Button type="submit" variant="outline" size="sm" disabled={busy}>{t(policy + 'save')}</Button>
    </SectionCardFooter>
  </form>
}

export function WorkforcePolicies(props: Props) {
  const { t } = useLocalization()
  const id = useId()
  const [draft, setDraft] = useState(''), [department, setDepartment] = useState<string | null>(null)
  const selected = props.locationId ? null : department
  return <>
    <SectionCardContent>
      {!props.locationId && <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); setDepartment(draft.trim() || null) }}>
        <div className="min-w-0 space-y-2"><Label htmlFor={id}>{t(policy + 'department')}</Label>
          <Input id={id} value={draft} maxLength={160} onChange={e => setDraft(e.target.value)} /></div>
        <Button variant="outline">{t(policy + 'scope')}</Button>
      </form>}
      <p className="break-words text-sm">{t(policy + 'editing')} <strong>{props.locationId ? t(policy + 'branch') : selected ?
        t(policy + 'selectedDepartment', { department: selected }) : t(policy + 'site')}</strong></p>
    </SectionCardContent>
    <RuleEditor key={JSON.stringify([props.siteId, props.locationId, selected])} {...props} department={selected} />
  </>
}
