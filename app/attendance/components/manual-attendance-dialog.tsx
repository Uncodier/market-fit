'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/client'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogForm, DialogHeader, DialogTitle, DialogTrigger } from '@/app/components/ui/dialog'
import { Input } from '@/app/components/ui/input'
import { Plus } from '@/app/components/ui/icons'
import { Label } from '@/app/components/ui/label'
import { NativeSelect } from '@/app/components/ui/native-select'
import { Textarea } from '@/app/components/ui/textarea'
import { createManualAttendance } from '../manual-actions'

export type ManualAttendanceInput = { employeeId: string; locationId: string; action: 'in' | 'out'; recordedAt: string; reason: string }
export type DemoManualAttendance = {
  employees: { id: string; display_name: string; employee_number: string | null }[]
  record: (input: ManualAttendanceInput) => boolean
}
type Props = {
  siteId: string; actorId: string; branches: { id: string; name: string }[]
  branch: string; day: string; onSaved: (day: string, branch: string) => void
  demo?: DemoManualAttendance
  employeeId?: string
}
const pageSize = 50
const selectClassName = 'border-input bg-background text-foreground'
const employees = z.array(z.object({ id: z.string().uuid(), display_name: z.string(), employee_number: z.string().nullable() }))

export function ManualAttendanceDialog(props: Props) {
  const { t } = useLocalization()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const close = () => setOpen(false)
  return <Dialog open={open} onOpenChange={value => { if (!saving) setOpen(value) }}>
    <DialogTrigger asChild><Button size="sm" variant={props.employeeId ? 'outline' : 'default'} disabled={!props.branches.length}>
      <Plus className="mr-2 size-4 shrink-0" aria-hidden /><span>{t('attendance.home.manualAdd')}</span>
    </Button></DialogTrigger>
    {open && <DialogContent size="sm" busy={saving}>
      <DialogHeader><DialogTitle>{t('attendance.home.manualAdd')}</DialogTitle>
        <DialogDescription>{t(props.demo ? 'attendance.demo.manualDescription' : 'attendance.home.manualDescription')}</DialogDescription></DialogHeader>
      <ManualForm {...props} close={close} saving={saving} setSaving={setSaving} />
    </DialogContent>}
  </Dialog>
}

function ManualForm({ siteId, actorId, branches, branch, day, onSaved, close, saving, setSaving, demo, employeeId: fixedEmployeeId }: Props & {
  close: () => void; saving: boolean; setSaving: (value: boolean) => void
}) {
  const { t } = useLocalization()
  const id = useId()
  const [page, setPage] = useState(0)
  const pending = useRef(false)
  const [error, setError] = useState('')
  const request = useRef<{ signature: string; id: string } | null>(null)
  const list = useSWR(demo ? null : ['manual-attendance-employees', actorId, siteId, page, fixedEmployeeId], async () => {
    const query = createClient().from('attendance_employees').select('id,display_name,employee_number')
      .eq('site_id', siteId).eq('employment_active', true).or(`user_id.is.null,user_id.neq.${actorId}`)
    const { data, error } = await (fixedEmployeeId ? query.eq('id', fixedEmployeeId).limit(1) :
      query.order('display_name').order('id').range(page * pageSize, (page + 1) * pageSize))
    if (error) throw new Error('Employees unavailable')
    return employees.parse(data)
  })
  const options = demo?.employees ?? list.data
  const fixedEmployee = options?.find(row => row.id === fixedEmployeeId)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    const values = new FormData(event.currentTarget)
    const employeeId = fixedEmployeeId ? fixedEmployee?.id : String(values.get('employee') ?? '')
    const locationId = String(values.get('branch') ?? '')
    const local = String(values.get('recordedAt') ?? '')
    const timestamp = Date.parse(`${local}Z`)
    const reason = String(values.get('reason') ?? '').trim()
    const action = values.get('action')
    if (!employeeId || !locationId || (action !== 'in' && action !== 'out') || !Number.isFinite(timestamp) || timestamp > Date.now() || !reason) {
      setError('manualInvalid')
      return
    }
    const recordedAt = new Date(timestamp).toISOString()
    const input = { employeeId, locationId, action, recordedAt, reason } satisfies ManualAttendanceInput
    if (demo) {
      if (!demo.record(input)) { setError('manualError'); return }
      close()
      onSaved(recordedAt.slice(0, 10), locationId)
      return
    }
    const signature = JSON.stringify(input)
    pending.current = true
    setSaving(true)
    setError('')
    try {
      if (request.current?.signature !== signature) request.current = { signature, id: crypto.randomUUID() }
      const result = await createManualAttendance({ siteId, ...input, requestId: request.current.id })
      if (!result.data) { setError('manualError'); return }
      close()
      onSaved(recordedAt.slice(0, 10), locationId)
    } catch {
      setError('manualError')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return <DialogForm onSubmit={submit}>
    <DialogBody className="space-y-4">
    <fieldset disabled={saving} className="grid min-w-0 gap-4">
      <div className="grid gap-2">
        <Label htmlFor={`${id}-employee`}>{t('attendance.home.employee')}</Label>
        {fixedEmployeeId ? <Input id={`${id}-employee`} readOnly value={fixedEmployee?.display_name ?? ''}
          placeholder={t(`attendance.home.${list.error ? 'manualEmployeesError' : !options ? 'loading' : 'manualNoEmployees'}`)} /> :
        <NativeSelect key={page} id={`${id}-employee`} name="employee" className={selectClassName} required disabled={!options?.length || !!list.error}>
          <option value="">{t(`attendance.home.${list.error ? 'manualEmployeesError' : !options ? 'loading' : options.length ? 'manualEmployee' : 'manualNoEmployees'}`)}</option>
          {(demo ? options : options?.slice(0, pageSize))?.map(row => <option key={row.id} value={row.id}>
            {[row.display_name, row.employee_number].filter(Boolean).join(' · ')}
          </option>)}
        </NativeSelect>}
      </div>
      {(list.error || page > 0 || (list.data?.length ?? 0) > pageSize) && <div className="flex flex-wrap gap-2">
        {list.error && <Button type="button" size="sm" variant="outline" onClick={() => void list.mutate()}>{t('common.retry')}</Button>}
        {page > 0 && <Button type="button" size="sm" variant="outline" onClick={() => setPage(page - 1)}>{t('attendance.home.previous')}</Button>}
        {(list.data?.length ?? 0) > pageSize && <Button type="button" size="sm" variant="outline" onClick={() => setPage(page + 1)}>{t('attendance.home.next')}</Button>}
      </div>}
      <div className="grid gap-2">
        <Label htmlFor={`${id}-branch`}>{t('attendance.home.branch')}</Label>
        <NativeSelect id={`${id}-branch`} name="branch" className={selectClassName} required defaultValue={branch || (branches.length === 1 ? branches[0].id : '')}>
          <option value="">{t('attendance.home.manualBranch')}</option>
          {branches.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </NativeSelect>
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-action`}>{t('attendance.home.action')}</Label>
        <NativeSelect id={`${id}-action`} name="action" className={selectClassName}><option value="in">{t('attendance.home.in')}</option><option value="out">{t('attendance.home.out')}</option></NativeSelect>
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-time`}>{t('attendance.home.manualTime')}</Label>
        <Input id={`${id}-time`} name="recordedAt" type="datetime-local" required min="0001-01-01T00:00"
          max={new Date().toISOString().slice(0, 16)} defaultValue={day ? `${day}T00:00` : undefined} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-reason`}>{t('attendance.home.manualReason')}</Label>
        <Textarea id={`${id}-reason`} name="reason" required maxLength={500} rows={3} />
      </div>
    </fieldset>
    {error && <p role="alert" className="text-sm text-destructive">{t(`attendance.home.${error}`)}</p>}
    </DialogBody>
    <DialogFooter>
      <DialogClose asChild><Button type="button" variant="outline" disabled={saving}>{t('common.cancel')}</Button></DialogClose>
      <Button type="submit" disabled={saving || (fixedEmployeeId ? !fixedEmployee : !options?.length) || !!list.error}>{t(`attendance.home.${saving ? 'manualSaving' : 'manualSave'}`)}</Button>
    </DialogFooter>
  </DialogForm>
}