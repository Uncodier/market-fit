import type { ReactNode } from 'react'
import { LayoutProvider } from '@/app/context/LayoutContext'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { TopBarPrimaryActionsSlot } from '@/app/components/navigation/topbar-primary-actions'

export function LibraryShell({ children }: { children: ReactNode }) {
  return <LocalizationProvider preferredLocale="en"><LayoutProvider>
    <header><TopBarPrimaryActionsSlot /></header>
    <main>{children}</main>
  </LayoutProvider></LocalizationProvider>
}