'use client'

import { useState, type ReactNode } from 'react'
import { CustomSelect } from '@/app/components/ui/custom-select'
import { Input } from '@/app/components/ui/input'
import { usePayrollText } from '@/app/payroll/workspace'
import { payFrequency, type ContractSchedule } from '@/lib/payroll/contracts'
import { nextContractDay, openEnd, terms, type ContractDetail } from './model'

const limits = [['daily', 1500], ['weekly', 10080], ['daily_cap', 1500], ['weekly_cap', 10080]] as const

export function readContractFields(form: FormData) {
  const num = (name: string) => {
    const value = form.get(name)
    return value ? Number(value) : null
  }
  const basis = form.get('basis')
  return terms.parse({
    type: form.get('type'), starts: form.get('starts'), ends: form.get('ends') || null,
    basis, rate: num('rate'), rate_unit: basis === 'hourly' ? 'hourly' : form.get('rate_unit'),
    frequency: form.get('frequency'), pay_lag: num('pay_lag'),
    attendance_required: basis === 'hourly' || form.has('attendance_required'),
    multiplier: basis === 'fixed' ? 1.5 : num('multiplier'), daily: num('daily'), weekly: num('weekly'),
    daily_cap: num('daily_cap'), weekly_cap: num('weekly_cap'),
    withholding: num('withholding'), contribution: num('contribution'), reason: form.get('reason'),
  })
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">{label}{children}</label>
}

export type HireTerms = { starts:string; unit:ContractSchedule['rate_unit']; rate:number }

export function ContractFields({ currency, record, hire }: { currency: string; record?: ContractDetail; hire?: HireTerms }) {
  const { p } = usePayrollText()
  const [hourly, setHourly] = useState(record ? record.basis === 'hourly' : hire?.unit === 'hourly')
  const [salaryUnit, setSalaryUnit] = useState((record?.rate_unit ?? hire?.unit) === 'weekly' ? 'weekly' : 'monthly')
  const [frequency, setFrequency] = useState<ContractSchedule['frequency'] | undefined>(record?.frequency)
  const selectedFrequency = frequency ?? (hourly ? 'weekly' : 'semimonthly')
  const unit = hourly ? 'hourly' : salaryUnit

  return <>
    <Field label={p('contractType')}><Input name="type" required maxLength={80} defaultValue={record?.contract_type} /></Field>
    <Field label={p('basis')}>
      <CustomSelect name="basis" value={hourly ? 'hourly' : 'fixed'} onChange={event => setHourly(event.target.value === 'hourly')}>
        <option value="fixed">{p('fixed')}</option><option value="hourly">{p('hourly')}</option>
      </CustomSelect>
    </Field>
    <Field label={p('starts')}><Input name="starts" type="date" required defaultValue={hire?.starts} min={record ? nextContractDay(record.starts) : '0001-01-01'} max={record?.ends ?? openEnd} /></Field>
    <Field label={p('ends')}><Input name="ends" type="date" min="0001-01-01" max={record?.last_employment_day ?? openEnd}
      defaultValue={record?.ends === openEnd ? undefined : record?.ends} required={!!record?.last_employment_day} /></Field>
    <Field label={p('rate', { currency })}>
      <Input key={unit} name="rate" required type="number" min="0.0001" max="10000000" step="0.0001"
        defaultValue={record?.rate_unit === unit ? record.rate : hire?.unit === unit ? hire.rate : undefined} />
    </Field>
    <Field label={p('rateUnit')}>
      {hourly ? <Input readOnly value={p('rateUnit.hourly')} /> :
        <CustomSelect name="rate_unit" value={salaryUnit} onChange={event => setSalaryUnit(event.target.value)}>
          <option value="monthly">{p('rateUnit.monthly')}</option><option value="weekly">{p('rateUnit.weekly')}</option>
        </CustomSelect>}
    </Field>
    <Field label={p('frequency')}>
      <CustomSelect name="frequency" value={selectedFrequency} onChange={event => setFrequency(payFrequency.parse(event.target.value))}>
        {payFrequency.options.map(value => <option key={value} value={value}>{p(`frequency.${value}`)}</option>)}
      </CustomSelect>
    </Field>
    <Field label={p('payLag')}><Input name="pay_lag" type="number" required min={0} max={31} step={1} defaultValue={record?.pay_lag ?? 0} /></Field>
    <div className="space-y-2 text-sm sm:col-span-2">
      <p className="text-muted-foreground">{p(`periodHint.${selectedFrequency}`)}{' '}
        {!hourly && p(unit === 'monthly' && selectedFrequency === 'semimonthly' ? 'salaryHalves' : 'salaryProration')}</p>
      {hourly ? <p>{p('attendanceRequired')}</p> : <>
        <label className="flex items-center gap-2 font-medium">
          <input type="checkbox" className="size-4" name="attendance_required" defaultChecked={record?.basis === 'fixed' && record.attendance_required} />
          {p('trackAttendance')}
        </label>
        <p className="text-muted-foreground">{p('fixedAttendanceHint')}</p>
      </>}
    </div>
    <details className="rounded-md border p-3 sm:col-span-2">
      <summary className="cursor-pointer text-sm font-medium">{p('advancedTerms')}</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label={p('withholdingPct')}><Input name="withholding" required type="number" min="0" max="100" step="0.0001" defaultValue={record?.withholding_pct ?? 0} /></Field>
        <Field label={p('contributionPct')}><Input name="contribution" required type="number" min="0" max="100" step="0.0001" defaultValue={record?.contribution_pct ?? 0} /></Field>
        {hourly && <Field label={p('multiplier')}><Input name="multiplier" required type="number" min="1" max="10" step="0.0001" defaultValue={record?.multiplier ?? 1.5} /></Field>}
        {hourly && limits.map(([name, max]) => <Field key={name} label={p(name)}>
          <Input name={name} type="number" min={0} max={max} defaultValue={record?.[name] ?? undefined} />
        </Field>)}
      </div>
    </details>
    <div className="sm:col-span-2"><Field label={p('reason')}><Input name="reason" required maxLength={200} /></Field></div>
  </>
}