'use client'

import { Suspense } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { shouldUseLayout } from '../../config/routes'

// No providers, requests, private labels or interactive controls during startup.
function ShellFrame({ mode }: { mode: 'initial' | 'embedded' | 'workspace' }) {
  return <div data-workspace-frame={mode} role="status" aria-busy="true" aria-label="Loading workspace"
    className="min-h-[100dvh] bg-background">
    <div aria-hidden="true" className="workspace-frame-rail" />
    <div aria-hidden="true" className="workspace-frame-header flex h-[var(--workspace-header-height,64px)] items-center border-b">
      <div className="mx-4 h-4 w-28 rounded bg-muted lg:mx-8" />
    </div>
    <div aria-hidden="true" className="px-4 py-6 lg:px-8">
      <div className="h-4 w-24 rounded bg-muted" />
    </div>
  </div>
}

function RouteFrame() {
  const query = useSearchParams()
  return <ShellFrame mode={query.get('artifact') === 'true' ? 'embedded' : 'workspace'} />
}

export function WorkspaceShellFallback() {
  return <Suspense fallback={<ShellFrame mode="initial" />}><RouteFrame /></Suspense>
}

export function AppStartupFallback() {
  const pathname = usePathname()
  return pathname && shouldUseLayout(pathname) ? <WorkspaceShellFallback /> : <div className="locale-public-placeholder" aria-hidden="true" />
}