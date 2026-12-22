import type { CSSProperties, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { SidebarToggle } from '@/app/control-center/components/SidebarToggle'
import type { PeopleWorkspace } from './use-people-workspace'

export function FinderFrame({ workspace, toolbar, children }: {
  workspace: PeopleWorkspace; toolbar: ReactNode; children: ReactNode
}) {
  const { isArtifact, sidebarWidth, isSidebarCollapsed, setIsSidebarCollapsed, showResultsOnMobile } = workspace
  const resultsLeft = (isArtifact ? 0 : sidebarWidth) + (isSidebarCollapsed ? 0 : 319)
  return <div
    data-testid="people-results"
    className={cn(
      'flex flex-col transition-all duration-300 ease-in-out min-w-0 min-h-0 fixed right-0 left-0 md:left-[var(--people-results-left)] top-[var(--topbar-height,64px)] bottom-0',
      !showResultsOnMobile ? 'hidden md:flex' : 'flex'
    )}
    style={{ '--people-results-left': `${resultsLeft}px` } as CSSProperties}
  >
    <div className="w-full z-[50]">
      <StickyHeader className="transition-all duration-300 ease-in-out pl-0 md:pl-4 !top-[var(--topbar-height,64px)] !fixed left-0 w-full md:left-[var(--people-results-left)] md:w-[calc(100%_-_var(--people-results-left))]">
        <div className="flex w-full min-w-0 items-center pl-2">
          <SidebarToggle isCollapsed={isSidebarCollapsed} onToggle={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
            ariaLabelShow="Show filters" ariaLabelHide="Hide filters" className="hidden md:flex z-50 mr-4 shrink-0" />
          <div className="transition-all duration-300 ease-in-out w-full min-w-0 pr-4 md:pr-12 overflow-x-auto">
            {toolbar}
          </div>
        </div>
      </StickyHeader>
    </div>
    {children}
  </div>
}