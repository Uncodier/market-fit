import { useState, type ReactNode } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import type { PayrollContext } from '../access'
import { templatePageSize, useContractTemplates } from '../template-access'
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

function TemplatePicker({ context }: { context: PayrollContext }) {
  const { p } = usePayrollText()
  const { t } = useLocalization()
  const [page, setPage] = useState(0)
  const { data, error, mutate } = useContractTemplates(context, page)
  const templates = error ? undefined : data
  return <div className="space-y-2 sm:col-span-2">
    <label>{p('template')}
      <select key={page} name="template" required className={selectClass} defaultValue="">
        <option value="">{p('chooseTemplate')}</option>
        {templates?.map(template => <option key={template.id} value={template.id}>{template.label}</option>)}
      </select>
    </label>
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