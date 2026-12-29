'use client'
import { PayrollRunsSkeleton } from './skeletons'

import useSWR from 'swr'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { FinanceStatementCard } from '@/app/finance/components/statement-card'
import { reportBody } from '@/app/finance/components/report-layout'
import { buttonVariants } from '@/app/components/ui/button'
import type { Context } from './configuration'
import { loadPayroll } from './actions'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Runs } from './runs'
import { PayrollWorkspace, usePayrollText } from './workspace'

function ConfiguredRuns({ context }: { context: Context }) {
  const { p } = usePayrollText()
  const { t } = useLocalization()
  const setup = useSWR(context.demo ? null : ['payroll-configuration', context.actor, context.site, 0], () => loadPayroll(context, 0), { keepPreviousData: false })
  if (context.demo || (!setup.error && setup.data?.calendar)) return <Runs context={context} />
  if (!setup.error && !setup.data) return <PayrollRunsSkeleton label={p('loading')}/>
  return <div className={reportBody}>
    {setup.error ? <p role="alert">{p('loadError')}</p> :
      <FinanceStatementCard title={p('setupFirst')} description={p('setupHint')} contentClassName="p-4 sm:px-6"><NavigationLink className={buttonVariants({variant:'secondary',size:'sm'})} href="/settings?tab=company">{t('settings.tabs.company')}</NavigationLink></FinanceStatementCard>}
  </div>
}
export default function PayrollPage() {
  return <PayrollWorkspace view="runs">{context => <ConfiguredRuns context={context} />}</PayrollWorkspace>
}
