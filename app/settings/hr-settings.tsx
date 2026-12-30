'use client'

import { useRef, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Label } from '@/app/components/ui/label'
import { NativeSelect } from '@/app/components/ui/native-select'
import { SectionCard, SectionCardContent, SectionCardFooter, SectionCardHeader } from '@/app/components/ui/section-card'
import { useLocalization } from '@/app/context/LocalizationContext'
import { useWorkspaceAccessSnapshot } from '@/app/context/WorkspaceAccessSnapshot'
import type { PeopleSource } from '@/app/hr/demo-people'
import { changeEmployee, readBranches } from '@/app/hr/people-actions'
import { scopeSchema } from '@/app/hr/people-contract'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { SettingsFormSkeleton } from './settings-form-skeleton'
import { EmployerProfileSettings } from './employer-profile-settings'

export function HrSettings({ siteId, actorId, demo }: { siteId: string; actorId?: string; demo: boolean }) {
  const { t } = useLocalization()
  const access = useWorkspaceAccessSnapshot()
  const sample = demo ? getWorkforceDemo(siteId) : null
  const parsed = scopeSchema.safeParse({ site: siteId, actor: actorId })
  const source = sample ? { demo: sample } : !demo && parsed.success ? { scope: parsed.data } : null
  if (!source) return <p role="status">{t('workforce.people.denied')}</p>
  const owner = access?.siteId === siteId && access.actor === actorId && access.read?.status === 'ready' &&
    access.read.role === 'owner' && !access.read.locationRestricted

  return <div className="grid min-w-0 gap-5" key={`${siteId}:${actorId}`}>
    <DomainEnrollment {...source} />
    {(owner || sample) && <EmployerProfileSettings {...source} />}
  </div>
}

function DomainEnrollment({ scope, demo }: PeopleSource) {
  const { t } = useLocalization()
  const branches = useSWR(scope ? ['branches', scope] : null, scope ? () => readBranches(scope) : null,
    { keepPreviousData: false, shouldRetryOnError: false })
  const rows = demo?.branches ?? branches.data
  const locked = useRef(false)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<'ruleSaved' | 'ruleFailed' | null>(null)

  if (branches.error) return <div role="alert" className="space-y-4">
    <p>{t('workforce.hr.unavailable')}</p>
    <Button variant="outline" onClick={() => void branches.mutate()}>{t('common.retry')}</Button>
  </div>
  if (!rows) return <SettingsFormSkeleton segment="hr" />

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!scope || locked.current) return
    const form = event.currentTarget
    const values = new FormData(form)
    locked.current = true
    setSaving(true)
    setResult(null)
    try {
      await changeEmployee(scope, {
        kind: 'domain', domain: String(values.get('domain')).trim(),
        branch: values.get('branch'), enabled: values.get('mode') === 'enable',
      })
      form.reset()
      setResult('ruleSaved')
    } catch {
      setResult('ruleFailed')
    } finally {
      locked.current = false
      setSaving(false)
    }
  }

  return <form onSubmit={save} onChange={() => setResult(null)}>
    <SectionCard id="hr">
      <SectionCardHeader title={t('workforce.hr.controls.domainTitle')} description={t('workforce.hr.controls.domainHint')} />
      <SectionCardContent>
        <fieldset disabled={saving || !scope} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="hr-domain">{t('workforce.hr.controls.domain')}</Label>
            <Input id="hr-domain" name="domain" placeholder="company.example" maxLength={253} required />
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="hr-branch">{t('workforce.hr.controls.domainBranch')}</Label>
            <NativeSelect id="hr-branch" name="branch" required defaultValue="" className="border-input bg-background focus:ring-ring">
              <option value="">{t('workforce.org.editor.chooseBranch')}</option>
              {rows.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </NativeSelect>
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="hr-mode">{t('workforce.hr.controls.domainChange')}</Label>
            <NativeSelect id="hr-mode" name="mode" required defaultValue="" className="border-input bg-background focus:ring-ring">
              <option value="">{t('workforce.hr.controls.chooseChange')}</option>
              <option value="disable">{t('workforce.hr.controls.disable')}</option>
              <option value="enable">{t('workforce.hr.controls.enable')}</option>
            </NativeSelect>
          </div>
        </fieldset>
        {demo && <p className="text-sm text-muted-foreground">{t('workforce.hr.settings.demo')}</p>}
        {result && <p role={result === 'ruleFailed' ? 'alert' : 'status'}>{t(`workforce.hr.controls.${result}`)}</p>}
      </SectionCardContent>
      {scope && <SectionCardFooter>
        <Button type="submit" size="sm" variant="outline" disabled={saving || !rows.length}>
          {t(saving ? 'common.saving' : 'workforce.hr.controls.saveRule')}
        </Button>
      </SectionCardFooter>}
    </SectionCard>
  </form>
}