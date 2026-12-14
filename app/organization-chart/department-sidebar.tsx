'use client'

import { ListSkeleton } from '@/app/hr/people-skeletons'

import { useContext } from 'react'
import { PeopleSidebar } from '@/app/hr/people-toolbar'
import { useLocalization } from '@/app/context/LocalizationContext'
import { CustomSelect } from '@/app/components/ui/custom-select'
import { Folder, Users } from '@/app/components/ui/icons'
import { SidebarFilterRow } from '@/app/components/ui/sidebar-filter-row'
import { cn } from '@/lib/utils'

export function DepartmentSidebar({ departments, selected, onSelect, failed, loading }: {
  departments:string[]; selected:string|null; onSelect:(name:string|null)=>void; failed:boolean; loading:boolean
}) {
  const { t } = useLocalization()
  const { collapsed } = useContext(PeopleSidebar)
  const title = t('workforce.org.departments'), all = t('workforce.org.allDepartments')
  return <aside className={cn('min-w-0 shrink-0 border-b bg-background md:w-[250px] md:border-b-0 md:border-r xl:w-[319px]', collapsed && 'md:hidden')}>
    <div className="space-y-2 p-3 md:sticky md:top-[var(--topbar-height,64px)] md:max-h-[calc(100dvh-var(--topbar-height))] md:overflow-y-auto md:p-4">
      {loading && !failed ? <ListSkeleton label={t('workforce.hr.loading')}/> : <><label className="block md:hidden"><span className="sr-only">{title}</span><CustomSelect value={selected ?? ''} onChange={e=>onSelect(e.target.value || null)}>
        <option value="">{all}</option>{departments.map(name=><option key={name} value={name}>{name}</option>)}
      </CustomSelect></label>
      <nav className="hidden md:block" aria-label={title}>
        <h2 className="mb-2 truncate text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{title}</h2>
        <SidebarFilterRow selected={selected === null} aria-pressed={selected === null} className="mb-[6.5px]"
          label={all} icon={<Users className="size-3.5" />} onClick={() => onSelect(null)} />
        {departments.map(name => (
          <SidebarFilterRow key={name} selected={selected === name} aria-pressed={selected === name} className="mb-[2px]"
            label={name} icon={<Folder className="size-3.5" />} onClick={() => onSelect(name)} />
        ))}
      </nav></>}
      {failed ? <p role="alert" className="px-2 text-xs text-muted-foreground">{t('workforce.org.departmentError')}</p> : null}
    </div>
  </aside>
}