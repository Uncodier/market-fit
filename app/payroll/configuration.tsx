'use client'
import { usePayrollText } from './workspace'
import { FinanceStatementCard } from '@/app/finance/components/statement-card'
import { AssignmentTable } from './settings/assignment-table'
import { ContractFields, readContractFields } from '@/app/hr/contracts/fields'
import { ContractSource } from './settings/contract-source'
import { useState } from 'react'
import type { z } from 'zod'
import type { setup } from '@/lib/payroll/contracts'
import type { PayrollContext } from './access'
import { PayrollActionDialog } from './action-dialog'
import { Input } from '@/app/components/ui/input'
import { assignContract, endContract } from './actions'
import { assignContractTemplate } from './template-access'

export type Context = PayrollContext

export function Field({ name, label, type = 'text', optional = false, step, max, min }: {
  name: string; label: string; type?: string; optional?: boolean; step?: string; max?: number; min?: number
}) {
  return <label className="grid content-start gap-1 text-sm font-medium">{label}
    <Input name={name} type={type} required={!optional} step={step} max={max} min={min} />
  </label>
}

export function Configuration({ context, data, reload, employeeId }: {
  context: Context; data: z.infer<typeof setup>; reload: () => Promise<unknown>; employeeId: string
}) {
  const { p } = usePayrollText()
  const [message, say] = useState('')
  const currency = data.calendar?.currency
  const employee = data.employees.find(row => row.id === employeeId)
  if (!employee) return <p role="alert">{p('loadError')}</p>
  if (!currency) return <p role="alert">{p('setupHint')}</p>

  async function save(f: FormData) {
    if (context.demo) return
    if (f.get('contractSource') === 'template') await assignContractTemplate(context, employeeId, f)
    else await assignContract(context, { employee: employeeId, ...readContractFields(f) })
    await reload()
    say(p('saved'))
  }

  async function end(f: FormData) {
    if (context.demo) return
    await endContract(context, { contract: f.get('contract'), end: f.get('end'), reason: f.get('reason') })
    await reload()
    say(p('earlyDone'))
  }

  const editor = (
    <PayrollActionDialog disabled={!!context.demo} wide title={p('publishTerms')} description={p('termsHint')} failure={p('notSaved')} submit={save}>
      <ContractSource context={context} manual={<ContractFields currency={currency} />} assignment={<>
        <Field name="starts" label={p('starts')} type="date" />
        <Field name="ends" label={p('ends')} type="date" optional />
        <Field name="rate" label={p('rate', { currency })} type="number" step="0.0001" min={0.0001} max={1e7} />
        <Field name="reason" label={p('reason')} />
      </>} />
    </PayrollActionDialog>
  )

  return <FinanceStatementCard title={p('config')} action={editor}>
    {message && <p role="status" className="px-6 py-3 text-sm">{message}</p>}
    <details open className="border-t bg-muted/5">
      <summary className="cursor-pointer px-6 py-4 text-sm font-medium">{p('assignments')}</summary>
      <AssignmentTable employees={[employee]} currency={currency} />
      {employee.assignments.length > 0 && <div className="border-t p-4 sm:px-6">
        <PayrollActionDialog disabled={!!context.demo} title={p('early')} action={p('publishEnd')} description={p('assignments')} failure={p('earlyError')} submit={end}>
          <label>{p('early')}
            <select className="mt-1 block h-10 w-full rounded-md border bg-background px-3 text-sm" required name="contract" defaultValue="">
              <option value="">{p('selectAssignment')}</option>
              {employee.assignments.map(a => <option key={a.id} value={a.id}>{employee.name} · {a.contract_type} · {a.starts}</option>)}
            </select>
          </label>
          <Field label={p('revisedEnd')} name="end" type="date" />
          <Field label={p('earlyReason')} name="reason" />
        </PayrollActionDialog>
      </div>}
    </details>
  </FinanceStatementCard>
}
