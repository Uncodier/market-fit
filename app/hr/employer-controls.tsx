'use client'

import { CapacitySkeleton } from './people-skeletons'

import { useId, useRef, useState, type FormEvent } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import { SectionCard, SectionCardHeader, SectionCardContent } from '@/app/components/ui/section-card'
import useSWR from 'swr'
import { Button } from '@/app/components/ui/button'
import { Checkbox } from '@/app/components/ui/checkbox'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger, DialogForm, DialogFooter, DialogBody, DialogClose } from '@/app/components/ui/dialog'
import { Input } from '@/app/components/ui/input'
import { Label } from '@/app/components/ui/label'
import { NativeSelect } from '@/app/components/ui/native-select'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { changeEmployee, provisionEmployee, readCapacity } from './people-actions'
import type { Branch,Scope } from './people-contract'
import { field,selectStyle,useSave } from './workspace'

export function Capacity({scope}:{scope:Scope}) {
  const {t}=useLocalization()
  const capacity=useSWR(['capacity',scope],()=>readCapacity(scope)), {busy,message,run}=useSave(capacity.mutate), data=capacity.data
  return <SectionCard><SectionCardHeader title={t('workforce.hr.controls.capacity')} description={t('workforce.hr.controls.capacityHint')}/><SectionCardContent>
    {capacity.error?<p role="alert">{t('workforce.hr.controls.unavailable')}</p>:!data?<CapacitySkeleton label={t('workforce.hr.controls.loading')}/>:<><dl className="grid grid-cols-2 gap-3 rounded-md bg-muted/40 p-3 sm:grid-cols-4">{(['included','active','additional','authorizedAdditional'] as const).map(key=><div key={key}><dt className="text-xs text-muted-foreground">{t(`workforce.hr.controls.${key}`)}</dt><dd className="text-lg font-semibold tabular-nums">{data[key]}</dd></div>)}</dl>
    {data.billingOwner?<form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void run(()=>changeEmployee(scope,{kind:'capacity',additional:Number(field(f,'additional'))}))}}>
      <label>{t('workforce.hr.controls.maximum')}<Input key={data.authorizedAdditional} type="number" min={data.additional} max={1000000} required name="additional" defaultValue={data.authorizedAdditional}/></label><Button disabled={busy}>{t('workforce.hr.controls.authorize')}</Button></form>:<p>{t('workforce.hr.controls.ownerOnly')}</p>}
      </>}{message&&<p role="status">{message}</p>}</SectionCardContent></SectionCard>
}
type ProvisionProps = {
  scope: Scope
  branches: Branch[]
  refresh: () => Promise<unknown>
  onBusyChange?: (busy: boolean) => void
}

export function ProvisionCard({scope,branches,refresh}:Pick<ProvisionProps,'scope'|'branches'|'refresh'>) {
  const {t}=useLocalization(), [open,setOpen]=useState(false), [busy,setBusy]=useState(false)
  const title=t('workforce.hr.controls.create'), description=t('workforce.org.createProfile.description')
  return <SectionCard><SectionCardHeader title={title} description={description}/><SectionCardContent>
    <Dialog open={open} onOpenChange={value=>{if(!busy)setOpen(value)}}>
      <DialogTrigger asChild><Button type="button">{t('workforce.org.createProfile.action')}</Button></DialogTrigger>
      <DialogContent busy={busy} aria-busy={busy}>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        {open && <Provision scope={scope} branches={branches} refresh={refresh} onBusyChange={setBusy}/>}
      </DialogContent>
    </Dialog>
  </SectionCardContent></SectionCard>
}

type ProvisionFormProps =
  | (ProvisionProps & { linkToProfile?: boolean })
  | { branches: Branch[]; scope?: never; refresh?: never; onBusyChange?: never; linkToProfile?: never }

const noRefresh = async () => {}

export function Provision({scope,branches,refresh=noRefresh,onBusyChange,linkToProfile=false}: ProvisionFormProps) {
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
  const feedback=<>{readOnlyNotice&&<p role="alert" className="text-sm text-destructive">{t('workforce.org.createProfile.demoHint')}</p>}{message&&<p role="status">{message}</p>}{employee&&<NavigationLink className="underline" href={linkToProfile?`/employee/${employee}`:`/hr/dossier/${employee}`}>{t(linkToProfile?'workforce.employee.open':'workforce.hr.review.dossier')}</NavigationLink>}</>
  return <DialogForm onSubmit={submit}><DialogBody className="space-y-3">{fields}{feedback}</DialogBody><DialogFooter>
    <DialogClose asChild><Button type="button" variant="outline" disabled={busy}>{t('common.cancel')}</Button></DialogClose>{submitButton}
  </DialogFooter></DialogForm>
}

export function DomainRule({scope,branches}:{scope:Scope;branches:Branch[]}) {
  const {t}=useLocalization()
  const locked=useRef(false)
  const [message,setMessage]=useState(''), [busy,setBusy]=useState(false)
  return <SectionCard><SectionCardHeader title={t('workforce.hr.controls.domainTitle')} description={t('workforce.hr.controls.domainHint')}/><SectionCardContent>
    <form onSubmit={async ev=>{
      ev.preventDefault();if(locked.current)return; locked.current=true;const form=ev.currentTarget, f=new FormData(form);setBusy(true);setMessage('')
      try {
        await changeEmployee(scope,{kind:'domain',domain:field(f,'domain'),branch:field(f,'branch'),enabled:field(f,'mode')==='enable'})
        setMessage(t('workforce.hr.controls.ruleSaved'));form.reset()
      } catch {setMessage(t('workforce.hr.controls.ruleFailed'))}
      finally {locked.current=false;setBusy(false)}
    }}><fieldset disabled={busy} className="grid gap-2 sm:grid-cols-2">
      <label>{t('workforce.hr.controls.domain')}<Input name="domain" placeholder="company.example" maxLength={253} required/></label>
      <select className={selectStyle} aria-label={t('workforce.hr.controls.domainBranch')} name="branch" required defaultValue=""><option value="">{t('workforce.org.editor.chooseBranch')}</option>{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select>
      <select className={selectStyle} aria-label={t('workforce.hr.controls.domainChange')} name="mode" required defaultValue=""><option value="">{t('workforce.hr.controls.chooseChange')}</option><option value="disable">{t('workforce.hr.controls.disable')}</option><option value="enable">{t('workforce.hr.controls.enable')}</option></select>
      <Button>{t('workforce.hr.controls.saveRule')}</Button></fieldset></form>{message && <p role="status">{message}</p>}
  </SectionCardContent></SectionCard>
}
