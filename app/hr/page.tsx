'use client'

import { ResultsSkeleton } from './people-skeletons'

import { useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { useLocalization } from '@/app/context/LocalizationContext'
import { ClipboardList, PlusCircle, Settings } from '@/app/components/ui/icons'
import { PeopleToolbar } from '@/app/hr/people-toolbar'
import { NativeSelect } from '@/app/components/ui/native-select'
import { ResponsiveTabsList } from '@/app/components/ui/responsive-tabs-list'
import { Tabs, TabsContent } from '@/app/components/ui/tabs'
import { PeopleWorkspace } from './workspace'
import { readBranches } from './people-actions'
import type { PeopleSource } from './demo-people'
import { state } from './people-contract'
import { EnrollmentQueue } from './enrollment-queue'
import { RosterImport } from './roster-import'
import { Capacity, DomainRule, ProvisionCard } from './employer-controls'

const sections = [
  { value:'enrollments', icon:ClipboardList },
  { value:'onboarding', icon:PlusCircle },
  { value:'settings', icon:Settings },
]

function Admin(source:PeopleSource) {
  const { scope,demo } = source
  const { t } = useLocalization()
  const [section, setSection] = useState('enrollments')
  const [filter, setFilter] = useState('pending')
  const branches = useSWR(scope ? ['branches',scope] : null,scope ? ()=>readBranches(scope) : null)
  const branchRows = demo?.branches ?? branches.data
  const { mutate } = useSWRConfig()
  // This cache is isolated by actor and site in PeopleWorkspace.
  const refresh = () => mutate(key => Array.isArray(key) && ['capacity','enrollments'].includes(key[0]))
  const tabs = sections.filter(tab => !demo || tab.value==='enrollments').map(({value,icon:Icon}) => ({value,label:t(`workforce.hr.${value}`),icon:<Icon/>}))
  return <Tabs value={section} onValueChange={setSection}>
    <PeopleToolbar
      tabs={<ResponsiveTabsList tabs={tabs} activeTab={section} onTabChange={setSection} aria-label={t('workforce.hr.sections')} overflowLabel={t('workforce.people.more')}/>}
      controls={section==='enrollments' && <NativeSelect aria-label={t('workforce.hr.state')} value={filter} onChange={e=>setFilter(e.target.value)}>
        {state.options.map(value=><option key={value} value={value}>{t(`workforce.hr.state.${value}`)}</option>)}
      </NativeSelect>}
    />
    <TabsContent key={section} value={section} className="m-0 space-y-4 px-4 py-5 lg:px-8">
      <div><h2 className="text-lg font-semibold tracking-tight">{t(`workforce.hr.${section}`)}</h2>
        <p className="text-sm text-muted-foreground">{t(`workforce.hr.${section}Description`)}</p></div>
      {branches.error ? <p role="alert">{t('workforce.hr.unavailable')}</p> : !branchRows ? <ResultsSkeleton view={section} label={t('workforce.hr.loading')}/> :
        section==='enrollments' ? <EnrollmentQueue key={filter} {...source} branches={branchRows} filter={filter}/> :
        !scope ? null : section==='onboarding' ? <div className="max-w-4xl space-y-5"><ProvisionCard scope={scope} branches={branchRows} refresh={refresh}/><RosterImport scope={scope} branches={branchRows} refresh={refresh}/></div> :
        <div className="max-w-4xl space-y-5"><Capacity scope={scope}/><DomainRule scope={scope} branches={branchRows}/></div>}
    </TabsContent>
  </Tabs>
}

export default function HrPage() {
  return <PeopleWorkspace>{source=><Admin {...source}/>}</PeopleWorkspace>
}
