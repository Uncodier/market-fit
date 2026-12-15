import type { ReactNode } from 'react'
import { CanvasBreadcrumbSlot } from '@/app/components/navigation/canvas-breadcrumb'
import { LocalizationProvider } from '@/app/context/LocalizationContext'

/** Mount the real topbar target separately from the page that owns its protected metadata. */
export function EditorPageShell({ canvasId, version, children }: { canvasId: string; version?: string; children?: ReactNode }) {
  return <LocalizationProvider preferredLocale="en">
    <header><CanvasBreadcrumbSlot canvasId={canvasId} version={version} /></header>
    <main>{children}</main>
  </LocalizationProvider>
}