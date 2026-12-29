'use client'

import { useId, useState, type FormEvent } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { Checkbox } from '@/app/components/ui/checkbox'
import { DialogForm, DialogFooter, DialogBody, DialogClose } from '@/app/components/ui/dialog'
import { Input } from '@/app/components/ui/input'
import { Label } from '@/app/components/ui/label'
import { NativeSelect } from '@/app/components/ui/native-select'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { provisionEmployee } from './people-actions'
import type { Branch,Scope } from './people-contract'
import { field, useSave } from './workspace'

type ProvisionProps = {
  scope: Scope
  branches: Branch[]
  refresh: () => Promise<unknown>
  onBusyChange?: (busy: boolean) => void
}

type ProvisionFormProps =
  | ProvisionProps
  | { branches: Branch[]; scope?: never; refresh?: never; onBusyChange?: never }

const noRefresh = async () => {}

export function Provision({scope,branches,refresh=noRefresh,onBusyChange}: ProvisionFormProps) {
  const {t}=useLocalization()
  const formId = useId()
  const [attendanceChoice, setAttendanceChoice] = useState<boolean | null>(null)
  const [hasEmail, setHasEmail] = useState(false)
  const [hasBranch, setHasBranch] = useState(false)
  const enabled = attendanceChoice ?? (hasEmail && hasBranch)
  const [employee,setEmployee]=useState('')
  const [readOnlyNotice,setReadOnlyNotice]=useState(false)
  const {busy,run,message}=useSave(refresh,onBusyChange)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (!scope) {
      setReadOnlyNotice(true)
      return
    }
    const form = event.currentTarget, data = new FormData(form)
    setEmployee('')
    await run(async () => {
        const id = await provisionEmployee(scope, {
          name: field(data,'name'), email: field(data,'email') || null,
          branch: field(data,'branch') || null, enableAttendance: enabled,
        })
        setEmployee(id)
        form.reset()
        setAttendanceChoice(null)
        setHasEmail(false)
        setHasBranch(false)
      })
  }
  const submitButton=<Button type="submit" disabled={busy}>{t(busy?'workforce.dossier.working':enabled?'workforce.hr.controls.withAttendance':'workforce.hr.controls.hrOnly')}</Button>
  const fields = (
    <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
      <div className="grid min-w-0 gap-2 sm:col-span-2">
        <Label htmlFor={`${formId}-name`}>{t('workforce.org.editor.name')}</Label>
        <Input id={`${formId}-name`} name="name" autoComplete="section-employee name" required maxLength={160} />
      </div>
      <div className="flex min-w-0 flex-col justify-end gap-2">
        <Label className="leading-tight" htmlFor={`${formId}-email`}>{t('workforce.hr.controls.email')}</Label>
        <Input id={`${formId}-email`} name="email" type="email" autoComplete="section-employee email" maxLength={254} required={enabled}
          onChange={event => setHasEmail(Boolean(event.target.value.trim()))} />
      </div>
      <div className="flex min-w-0 flex-col justify-end gap-2">
        <Label className="leading-tight" htmlFor={`${formId}-branch`}>{t('workforce.hr.controls.primary')}</Label>
        <NativeSelect id={`${formId}-branch`} name="branch" required={enabled}
          onChange={event => setHasBranch(Boolean(event.target.value))}
          className="h-11 truncate border-input bg-background pl-2.5 text-base focus:ring-ring md:text-sm">
          <option value="">{t('workforce.hr.unassigned')}</option>
          {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
        </NativeSelect>
      </div>
      <Label htmlFor={`${formId}-attendance`} className="flex items-start gap-3 rounded-lg border bg-muted/30 p-3 font-normal leading-5 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 cursor-pointer sm:col-span-2">
        <Checkbox id={`${formId}-attendance`} className="mt-0.5 size-4" checked={enabled} disabled={busy}
          onCheckedChange={checked => setAttendanceChoice(checked === true)} />
        <span className="min-w-0">{t('workforce.hr.controls.attendanceOption')}</span>
      </Label>
    </fieldset>
  )
  const feedback=<>
    {readOnlyNotice && <p role="alert" className="text-sm text-destructive">{t('workforce.org.createProfile.demoHint')}</p>}
    {message && <p role="status">{message}</p>}
    {employee && <NavigationLink className="underline" href={`/employee/${employee}`}>{t('workforce.employee.open')}</NavigationLink>}
  </>
  return <DialogForm onSubmit={submit}><DialogBody className="space-y-3">{fields}{feedback}</DialogBody><DialogFooter>
    <DialogClose asChild><Button type="button" variant="outline" disabled={busy}>{t('common.cancel')}</Button></DialogClose>{submitButton}
  </DialogFooter></DialogForm>
}
