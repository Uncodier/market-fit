'use client'

import { useRef, type ReactNode, type Ref } from 'react'
import { Button } from '@/app/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/app/components/ui/dropdown-menu'
import { MoreHorizontal } from '@/app/components/ui/icons'
import { useLocalization } from '@/app/context/LocalizationContext'

export function RowMenu({ label, children, triggerRef }: {
  label: string; children: ReactNode; triggerRef?: Ref<HTMLButtonElement>
}) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button ref={triggerRef} type="button" variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label={label}>
        <MoreHorizontal className="size-4" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">{children}</DropdownMenuContent>
  </DropdownMenu>
}

export function EmployeeRowMenu({ name, action, onOpen }: {
  name: string; action: string; onOpen: (trigger: HTMLButtonElement) => void
}) {
  const { t } = useLocalization()
  const trigger = useRef<HTMLButtonElement>(null)
  return <RowMenu label={`${t('workforce.hr.action')}: ${name}`} triggerRef={trigger}>
    <DropdownMenuItem aria-haspopup="dialog" onSelect={() => {
      if (trigger.current) onOpen(trigger.current)
    }}>{action}</DropdownMenuItem>
  </RowMenu>
}
