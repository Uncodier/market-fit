import { useState, type ReactNode } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { attendanceLabel } from '@/app/hr/contracts/model'
import type { PayrollContext } from '../access'
import { templatePageSize, useContractTemplates, type ContractTemplate } from '../template-access'
import { usePayrollText } from '../workspace'

const selectClass = 'mt-1 block h-10 w-full rounded-md border bg-background px-3 text-sm'

export function ContractSource({ context, manual, assignment }: { context: PayrollContext; manual: ReactNode; assignment: ReactNode }) {
  const { p } = usePayrollText()
  const [source, setSource] = useState('new')
  return <>
    <label className="sm:col-span-2">{p('contractSource')}
      <select name="contractSource" className={selectClass} value={source} onChange={event => setSource(event.target.value)}>
        <option value="new">{p('createContract')}</option>
        <option value="template">{p('useTemplate')}</option>
      </select>
    </label>
    {source === 'template' ? <><TemplatePicker context={context}/>{assignment}</> : manual}
  </>
}

export function TemplateSchedule({ template }: { template: ContractTemplate }) {
  const { p } = usePayrollText()
  return <div className="space-y-1 text-sm">
    <p>{p(`frequency.${template.frequency}`)} · {template.pay_lag ? p('payAfterEnd', { days: template.pay_lag }) : p('payAtEnd')}</p>
    <p className="text-muted-foreground">{p(attendanceLabel(template))}</p>
  </div>
}

export function TemplateSelect({ templates, chooseFirst = false }: { templates: ContractTemplate[]; chooseFirst?: boolean }) {
  const { p } = usePayrollText()
  const [selected, setSelected] = useState(chooseFirst ? templates[0]?.id ?? '' : '')
  const template = templates.find(t => t.id === selected)
  return <div className="space-y-2 sm:col-span-2">
    <label>{p('template')}
      <select name="template" required className={selectClass} value={template?.id ?? ''} onChange={event => setSelected(event.target.value)}>
        <option value="">{p('chooseTemplate')}</option>
        {templates.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
    </label>
    {template && <div className="rounded-md bg-muted/40 p-3 text-sm" aria-live="polite">
      <p className="font-medium">{p(template.basis)} · {p('rateUnit')}: {p(`rateUnit.${template.rate_unit}`)}</p>
      <TemplateSchedule template={template} />
    </div>}
  </div>
}

function TemplatePicker({ context }: { context: PayrollContext }) {
  const { p } = usePayrollText()
  const { t } = useLocalization()
  const [page, setPage] = useState(0)
  const { data, error, mutate } = useContractTemplates(context, page)
  const templates = error ? undefined : data
  return <div className="space-y-2 sm:col-span-2">
    <TemplateSelect key={page} templates={templates ?? []} />
    {error ? <div className="flex flex-wrap items-center gap-2">
      <p className="text-sm text-destructive" role="alert">{p('templatesError')}</p>
      <Button type="button" size="sm" variant="outline" onClick={() => void mutate()}>{t('common.retry')}</Button>
    </div> : !templates ? <p className="text-sm" role="status">{p('loading')}</p> : !templates.length ?
      <p className="text-sm text-muted-foreground">{p('noTemplates')}</p> : null}
    {(page > 0 || templates?.length === templatePageSize) && <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>{p('previousTemplates')}</Button>
      <Button type="button" size="sm" variant="outline" disabled={templates?.length !== templatePageSize} onClick={() => setPage(page + 1)}>{p('nextTemplates')}</Button>
    </div>}
  </div>
}