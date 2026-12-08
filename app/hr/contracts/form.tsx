'use client'

import { useDeferredValue, useEffect, useRef, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { CustomSelect } from '@/app/components/ui/custom-select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/app/components/ui/dialog'
import { Input } from '@/app/components/ui/input'
import { RelationSelect, type RelationSelectValue } from '@/app/components/ui/relation-select'
import { findManagers } from '@/app/hr/people-actions'
import type { PayrollContext } from '@/app/payroll/access'
import { createContract, reviseContract } from './actions'
import { nextContractDay, openEnd, terms, type ContractDetail } from './model'

const integerFields = [ ['daily', 1500], ['weekly', 10080], ['daily_cap', 1500], ['weekly_cap', 10080] ] as const

export function ContractForm({ context, currency, record, onClose, onSaved, onCloseAutoFocus }: {
  context: PayrollContext; currency: string; record?: ContractDetail
  onClose: () => void; onSaved: (id: string) => void; onCloseAutoFocus?: (event: Event) => void
}) {
  const { t } = useLocalization()
  const p = (key: string) => t(`workforce.payroll.${key}`)
  const c = (key: string) => t(`workforce.contracts.${key}`)
  const [employee, setEmployee] = useState<RelationSelectValue>(null)
  const [query, setQuery] = useState('')
  const search = useDeferredValue(query.trim().slice(0, 100))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const { site, actor } = context
  const matches = useSWR(!record && search && !context.demo ? ['contract-employees', site, actor, search] : null,
    () => findManagers({ site, actor }, search))
  const options = query.trim() === search ? (matches.data ?? []).map(person => ({
    id: person.id, label: person.display_name, description: person.employee_number ?? undefined,
  })) : []

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || context.demo || (!record && employee?.mode !== 'existing')) return
    const form = new FormData(event.currentTarget)
    const str = (key: string) => String(form.get(key) ?? '')
    const num = (key: string) => str(key) === '' ? null : Number(str(key))
    setSaving(true)
    setError(false)
    try {
      const values = terms.parse({
        type: str('type'), starts: str('starts'), ends: str('ends') || null, basis: str('basis'),
        rate: num('rate'), multiplier: num('multiplier'), daily: num('daily'), weekly: num('weekly'),
        daily_cap: num('daily_cap'), weekly_cap: num('weekly_cap'), withholding: num('withholding'),
        contribution: num('contribution'), reason: str('reason'),
      })
      const id = record ? await reviseContract({ site, actor }, record.id, values) :
        await createContract({ site, actor }, employee?.mode === 'existing' ? employee.id : null, values)
      if (!active.current) return
      toast.success(c('saved'))
      onSaved(id)
    } catch {
      if (active.current) setError(true)
    } finally {
      if (active.current) setSaving(false)
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !saving) onClose() }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl" busy={saving} onCloseAutoFocus={onCloseAutoFocus}>
      <DialogHeader>
        <DialogTitle>{c(record ? 'edit' : 'create')}</DialogTitle>
        <DialogDescription>{c(record ? 'editHint' : 'createHint')}</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        {record ? <p className="text-sm font-medium">{p('employee')}: {record.employee}</p> :
          <RelationSelect label={p('employee')} placeholder={p('chooseEmployee')} value={employee} onValueChange={setEmployee}
            options={options} onSearchChange={setQuery} filterOptions={false} disabled={saving}
            emptyMessage={c(matches.error ? 'employeeError' : matches.isLoading ? 'loading' : search ? 'noEmployees' : 'employeeSearch')} />}
        <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
          <Field label={p('contractType')}><Input name="type" required maxLength={80} defaultValue={record?.contract_type} /></Field>
          <Field label={p('basis')}><CustomSelect name="basis" defaultValue={record?.basis ?? 'hourly'}>
            <option value="hourly">{p('hourly')}</option><option value="fixed">{p('fixed')}</option>
          </CustomSelect></Field>
          <Field label={p('starts')}><Input name="starts" type="date" required min={record ? nextContractDay(record.starts) : '0001-01-01'} max={record?.ends ?? openEnd} /></Field>
          <Field label={p('ends')}><Input name="ends" type="date" min="0001-01-01" max={record?.last_employment_day ?? openEnd}
            defaultValue={record?.ends === openEnd ? undefined : record?.ends} required={!!record?.last_employment_day} /></Field>
          <Field label={t('workforce.payroll.rate', { currency })}><Input name="rate" required type="number" min="0.0001" max="10000000" step="0.0001" defaultValue={record?.rate} /></Field>
          <Field label={p('multiplier')}><Input name="multiplier" required type="number" min="1" max="10" step="0.0001" defaultValue={record?.multiplier} /></Field>
          {integerFields.map(([name, max]) => <Field key={name} label={p(name)}>
            <Input name={name} type="number" min={0} max={max} defaultValue={record?.[name] ?? undefined} />
          </Field>)}
          <Field label={p('withholdingPct')}><Input name="withholding" required type="number" min="0" max="100" step="0.0001" defaultValue={record?.withholding_pct} /></Field>
          <Field label={p('contributionPct')}><Input name="contribution" required type="number" min="0" max="100" step="0.0001" defaultValue={record?.contribution_pct} /></Field>
          <div className="sm:col-span-2"><Field label={p('reason')}><Input name="reason" required maxLength={200} /></Field></div>
        </fieldset>
        {error && <p role="alert" className="text-sm text-destructive">{c('saveError')}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" disabled={saving || (!record && employee?.mode !== 'existing')}>{saving ? c('saving') : c(record ? 'publishRevision' : 'create')}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="grid content-start gap-1.5 text-sm font-medium">{label}{children}</label>
}