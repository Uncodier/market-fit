'use client'

import { Suspense, type ReactNode } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { shouldUseLayout } from '../../config/routes'
import { workspaceShellContent } from '../../workspace-preview/shell-content'

// No providers, requests, private labels or interactive controls during startup.
function ShellFrame({ mode, children }: { mode: 'initial' | 'embedded' | 'workspace'; children?: ReactNode }) {
  return <div data-workspace-frame={mode} role="status" aria-busy="true" aria-label="Loading workspace"
    className="min-h-[100dvh] bg-background">
    <div aria-hidden="true" className="workspace-frame-rail" />
    <div aria-hidden="true" className="workspace-frame-header flex h-[var(--workspace-header-height,64px)] items-center border-b">
      <div className="mx-4 h-4 w-28 rounded bg-muted lg:mx-8" />
    </div>
    {children ? <div aria-hidden="true" inert className="h-[calc(100dvh-var(--topbar-height,64px))] min-w-0 overflow-hidden motion-reduce:[&_.animate-pulse]:animate-none">
      {children}
    </div> : <div aria-hidden="true" className="px-4 py-6 lg:px-8">
      <div className="h-4 w-24 rounded bg-muted" />
    </div>}
  </div>
}

// The locale mask is rendered alongside the real page during SSR, even when hidden.
// Reserve only chrome here: the route owns the sole full-sized skeleton.
export function WorkspaceLocaleFrame() {
  return <ShellFrame mode="initial" />
}

function RouteFrame({ pathname }: { pathname: string }) {
  const query = useSearchParams()
  if (query.get('artifact') === 'true') return <ShellFrame mode="embedded" />
  const workflow = pathname === '/robots' && query.get('mode') === 'workflow'
  // Keep the body visible even when hydration needs the lazy shape chunk.
  const pending = <div className="h-full animate-pulse motion-reduce:animate-none">
    <div className="flex h-[var(--workspace-header-height,64px)] items-center justify-between border-b px-4 lg:px-8">
      <div className="h-8 w-24 rounded-full bg-muted" /><div className="h-8 w-16 rounded-full bg-muted" />
    </div>
    {workflow ? <div className="grid h-full place-items-center">
      <div className="h-56 w-80 max-w-full rounded-3xl border bg-muted/40" />
    </div> : (pathname === '/campaigns' || pathname === '/leads') && (
      <div className="space-y-3 p-4 md:p-8">
        {Array.from({ length: 8 }, (_, index) => <div key={index}
          className={pathname === '/campaigns' ? 'h-44 w-80 max-w-full rounded-xl bg-muted/50 md:h-14 md:w-full' : 'h-14 rounded-xl bg-muted/50'} />)}
      </div>
    )}
  </div>
  return <ShellFrame mode="workspace">
    <Suspense key={pathname} fallback={pending}>
      {workspaceShellContent(pathname, query)}
    </Suspense>
  </ShellFrame>
}

export function WorkspaceShellFallback() {
  const pathname = usePathname()
  return <Suspense fallback={<ShellFrame mode="initial" />}>
    <RouteFrame pathname={pathname} />
  </Suspense>
}

export function AppStartupFallback() {
  const pathname = usePathname()
  return pathname && shouldUseLayout(pathname) ? <WorkspaceShellFallback /> : <div className="locale-public-placeholder" aria-hidden="true" />
}