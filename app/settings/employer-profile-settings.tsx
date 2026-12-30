'use client'

import { useRef, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { SectionCard, SectionCardContent, SectionCardFooter, SectionCardHeader } from '@/app/components/ui/section-card'
import { Skeleton } from '@/app/components/ui/skeleton'
import { Textarea } from '@/app/components/ui/textarea'
import { useLocalization } from '@/app/context/LocalizationContext'
import type { PeopleSource } from '@/app/hr/demo-people'
import { loadEmployerProfile, saveRecruitment } from '@/app/hr/recruitment/actions'
import { recruitmentDemo } from '@/app/hr/recruitment/demo'
import { Field, field } from '@/app/hr/recruitment/forms'
import { slugPattern } from '@/app/hr/recruitment/model'

export function EmployerProfileSettings({ scope, demo }: PeopleSource) {
  const { t } = useLocalization()
  const profile = useSWR(scope ? ['employer-profile', scope] : null, () => loadEmployerProfile(scope), {
    // Do not replace an in-progress draft or advance its revision on focus.
    revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false, keepPreviousData: false,
  })
  const portal = demo ? recruitmentDemo(demo, { section: 'Jobs', page: 1, search: '' }).portal : profile.data
  const locked = useRef(false)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<'saved' | 'failed' | null>(null)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!scope || portal === undefined || locked.current) return
    const values = new FormData(event.currentTarget)
    locked.current = true
    setSaving(true)
    setResult(null)
    try {
      await saveRecruitment(scope, {
        action: 'portal', revision: portal?.revision, slug: field(values, 'slug'), name: field(values, 'name'),
        about: field(values, 'about'), notice: field(values, 'notice'), retention: Number(field(values, 'retention')),
        talent: values.has('talent'), published: values.has('published'),
      })
      await profile.mutate()
      setResult('saved')
    } catch {
      setResult('failed')
    } finally {
      locked.current = false
      setSaving(false)
    }
  }

  return <SectionCard id="employer-profile">
    <SectionCardHeader title={t('workforce.hr.employer.title')} description={t('workforce.hr.employer.hint')} />
    {profile.error ? <SectionCardContent role="alert">
      <p>{t('workforce.hr.employer.unavailable')}</p>
      <Button variant="outline" onClick={() => void profile.mutate()}>{t('common.retry')}</Button>
    </SectionCardContent> : portal === undefined ? <SectionCardContent>
      <Skeleton className="h-40 w-full" role="status" aria-label={t('workforce.hr.loading')} />
    </SectionCardContent> : <form key={portal?.revision ?? 'new'} onSubmit={save} onChange={() => setResult(null)}>
      <SectionCardContent>
        <fieldset disabled={saving || !scope} className="grid min-w-0 gap-4 text-sm">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('workforce.hr.employer.name')}>
              <Input name="name" required maxLength={120} defaultValue={portal?.name} />
            </Field>
            <Field label={t('workforce.hr.employer.slug')}>
              <Input name="slug" required pattern={slugPattern} title={t('workforce.hr.employer.slugHint')}
                placeholder="company-name" readOnly={!!portal} defaultValue={portal?.slug} />
            </Field>
          </div>
          <Field label={t('workforce.hr.employer.about')}>
            <Textarea name="about" required maxLength={2000} defaultValue={portal?.about} />
          </Field>
          <Field label={t('workforce.hr.employer.notice')}>
            <Textarea name="notice" required maxLength={2000} defaultValue={portal?.notice} />
          </Field>
          <Field label={t('workforce.hr.employer.retention')}>
            <Input name="retention" type="number" required min={30} max={1095} defaultValue={portal?.retention ?? 365} />
          </Field>
          <label><input type="checkbox" name="talent" defaultChecked={portal?.talent} /> {t('workforce.hr.employer.talent')}</label>
          <label><input type="checkbox" name="published" defaultChecked={portal?.published} /> {t('workforce.hr.employer.publish')}</label>
        </fieldset>
        {demo && <p className="text-sm text-muted-foreground">{t('workforce.hr.employer.demo')}</p>}
        {result && <p role={result === 'failed' ? 'alert' : 'status'}>{t(`workforce.hr.employer.${result}`)}</p>}
      </SectionCardContent>
      {scope && <SectionCardFooter>
        <Button type="submit" size="sm" variant="outline" disabled={saving}>
          {t(saving ? 'common.saving' : 'workforce.hr.employer.save')}
        </Button>
      </SectionCardFooter>}
    </form>}
  </SectionCard>
}