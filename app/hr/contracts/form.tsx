'use client'

import { useDeferredValue, useEffect, useRef, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/app/components/ui/dialog'
import { RelationSelect, type RelationSelectValue } from '@/app/components/ui/relation-select'
import { SelectorListSkeleton } from '@/app/components/ui/selector-list-skeleton'
import { findManagers } from '@/app/hr/people-actions'
import type { PayrollContext } from '@/app/payroll/access'
import { createContract, reviseContract } from './actions'
import { ContractFields, readContractFields, type HireTerms } from './fields'
import type { ContractDetail } from './model'

export function ContractForm({ focusField, context, currency, record, hire, onClose, onSaved, onCloseAutoFocus }: {
  focusField?: string; context: PayrollContext; currency: string; record?: ContractDetail
  hire?: HireTerms & { employee:string; name:string; assign:(terms:ReturnType<typeof readContractFields>)=>Promise<string> }
  onClose: () => void; onSaved: (id: string) => void; onCloseAutoFocus?: (event: Event) => void
}) {
  const { t } = useLocalization()
  const p = (key: string) => t(`workforce.payroll.${key}`)
  const c = (key: string) => t(`workforce.contracts.${key}`)
  const [employee, setEmployee] = useState<RelationSelectValue>(hire ? {mode:'existing',id:hire.employee,label:hire.name} : null)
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
    setSaving(true)
    setError(false)
    try {
      const values = readContractFields(form)
      if (hire && (values.rate!==hire.rate || values.rate_unit!==hire.unit || values.starts!==hire.starts)) {
        setError(true)
        return
      }
      const id = hire ? await hire.assign(values) : record ? await reviseContract({ site, actor }, record.id, values) :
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
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl" busy={saving} onCloseAutoFocus={onCloseAutoFocus}
      onOpenAutoFocus={event => {
        if (!focusField || !(event.target instanceof HTMLElement)) return
        const control = event.target.querySelector('form')?.elements.namedItem(focusField)
        if (!(control instanceof HTMLElement)) return
        event.preventDefault()
        const advanced = control.closest('details')
        if (advanced) advanced.open = true
        control.focus()
      }}>
      <DialogHeader>
        <DialogTitle>{c(record ? 'edit' : 'create')}</DialogTitle>
        <DialogDescription>{c(record ? 'editHint' : 'createHint')}</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        {record || hire ? <p className="text-sm font-medium">{p('employee')}: {record?.employee ?? hire?.name}</p> :
          <RelationSelect label={p('employee')} placeholder={p('chooseEmployee')} value={employee} onValueChange={setEmployee}
            options={options} onSearchChange={setQuery} filterOptions={false} allowCreate={false} disabled={saving}
            emptyMessage={matches.error ? c('employeeError') : matches.isLoading ? <SelectorListSkeleton kind="member" label={c('loading')}/>
              : c(search ? 'noEmployees' : 'employeeSearch')} />}
        <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
          <ContractFields currency={currency} record={record} hire={hire} />
        </fieldset>
        {error && <p role="alert" className="text-sm text-destructive">{c('saveError')} {hire && 'Check the accepted start date, rate and unit. Refresh the hire before retrying.'}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" disabled={saving || (!record && employee?.mode !== 'existing')}>{saving ? c('saving') : c(record ? 'publishRevision' : 'create')}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
