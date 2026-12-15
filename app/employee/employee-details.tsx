'use client'

import { useRef, useState } from 'react'
import useSWR from 'swr'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { useLocalization } from '@/app/context/LocalizationContext'
import { changeEmployee, readBranches } from '@/app/hr/people-actions'
import type { Scope } from '@/app/hr/people-contract'
import { field, useSave } from '@/app/hr/workspace'
import { EmployeeEditor } from '@/app/organization-chart/employee-editor'
import type { readEmployeeProfile } from './actions'
import { EmployeePersonalDetails } from './personal-details'

type Profile = NonNullable<Awaited<ReturnType<typeof readEmployeeProfile>>>
const fields = [
  ['name', 'name', 'display_name'], ['number', 'number', 'employee_number'],
  ['title', 'titleField', 'job_title'], ['department', 'department', 'department'],
] as const

export function EmployeeDetails({ profile, scope, refresh }: { profile: Profile; scope?: Scope; refresh: () => Promise<unknown> }) {
  const { t } = useLocalization()
  const [editing, setEditing] = useState(false)
  const [section, setSection] = useState<'manager' | 'branch' | null>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const branches = useSWR(scope && section ? ['branches', scope] : null, () => readBranches(scope))
  const { busy, run, message } = useSave(refresh)
  const editable = !!scope && profile.employment_active
  const label = (key: string) => t(`workforce.org.editor.${key}`)

  return <div className="space-y-4">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{t('workforce.employee.details')}</h2>
      {editable && <Button ref={editButton} type="button" size="sm" variant="ghost" disabled={busy || editing}
        onClick={() => setEditing(true)}>{t('workforce.employee.editProfile')}</Button>}
    </div>
    {editing && scope ? <form onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      void run(async () => {
        await changeEmployee(scope, { kind:'directory', employee:profile.id, name:field(data,'name'), number:field(data,'number'),
          title:field(data,'title'), department:field(data,'department') })
      })
    }}>
      <fieldset disabled={busy} className="space-y-3">
        {fields.map(([key, title, property]) => <label key={key} className="grid gap-1 text-sm text-muted-foreground">
          {label(title)}<Input autoFocus={key === 'name'} name={key} required={key === 'name'} maxLength={160} defaultValue={profile[property] ?? ''} className="text-foreground" />
        </label>)}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" type="submit">{label('saveProfile')}</Button>
          <Button size="sm" type="button" variant="outline" onClick={() => { setEditing(false); requestAnimationFrame(() => editButton.current?.focus()) }}>{t('common.close')}</Button>
        </div>
      </fieldset>
    </form> : <dl className="divide-y text-sm">
      {fields.map(([key, title, property]) => <div key={key} className="space-y-1 py-2">
        <dt className="text-muted-foreground">{label(title)}</dt><dd className="break-words">{profile[property] || '—'}</dd>
      </div>)}
    </dl>}
    {message && <p role="status" className="text-sm">{message}</p>}
    <dl className="divide-y border-t text-sm">
      <div className="flex items-center justify-between gap-2 py-2">
        <div className="min-w-0"><dt className="text-muted-foreground">{t('workforce.hr.branch')}</dt><dd className="break-words">{profile.branch_name ?? t('workforce.hr.unassigned')}</dd></div>
        {editable && <Button type="button" size="sm" variant="ghost" aria-haspopup="dialog" onClick={event => { opener.current = event.currentTarget; setSection('branch') }}>{t('workforce.employee.editBranches')}</Button>}
      </div>
      <div className="flex items-center justify-between gap-2 py-2">
        <div className="min-w-0"><dt className="text-muted-foreground">{t('workforce.org.reportsTo')}</dt><dd className="break-words">{profile.manager_id ?
          <NavigationLink className="underline underline-offset-4" href={`/employee/${profile.manager_id}`}>{profile.manager_name ?? t('workforce.org.managerProfile')}</NavigationLink> :
          t(profile.needs_reassignment ? 'workforce.org.reassign' : 'workforce.org.noManager')}</dd></div>
        {editable && <Button type="button" size="sm" variant="ghost" aria-haspopup="dialog" onClick={event => { opener.current = event.currentTarget; setSection('manager') }}>{t('workforce.employee.editManager')}</Button>}
      </div>
    </dl>
    <EmployeePersonalDetails scope={scope ? { ...scope, employee: profile.id } : undefined} />
    {scope && section && <EmployeeEditor scope={scope} e={profile} branches={branches.data ?? []} initialSection={section}
      close={() => setSection(null)} refresh={refresh} restoreFocus={() => opener.current?.focus()} />}
  </div>
}