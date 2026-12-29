'use client'

import { createContext, useContext, type ComponentProps } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import { SidebarToggle } from '@/app/control-center/components/SidebarToggle'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { ListToolbar } from '@/app/components/ui/list-toolbar'

export const PeopleSidebar = createContext({collapsed:false,toggle:()=>{}})

export function PeopleToolbar({departments,...props}:ComponentProps<typeof ListToolbar> & {departments:boolean}) {
  const { t } = useLocalization()
  const { collapsed,toggle } = useContext(PeopleSidebar)
  return <StickyHeader className="bg-background backdrop-blur-none supports-[backdrop-filter]:bg-background">
    <div className="flex w-full min-w-0 items-center gap-2 py-3 md:gap-3">
      {departments && <SidebarToggle className="hidden md:flex" isCollapsed={collapsed} onToggle={toggle}
        ariaLabelShow={t('workforce.org.showDepartments')} ariaLabelHide={t('workforce.org.hideDepartments')} />}
      <ListToolbar {...props}/>
    </div>
  </StickyHeader>
}
