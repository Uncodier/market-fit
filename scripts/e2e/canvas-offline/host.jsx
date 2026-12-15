import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AuthContext } from '@/app/components/auth/auth-context'
import { WorkspaceAccessSnapshot } from '@/app/context/WorkspaceAccessSnapshot'
import { PermissionProvider } from '@/app/context/PermissionContext'
import { ScreenAccessProvider } from '@/app/context/ScreenAccessContext'
import { LayoutProvider } from '@/app/context/LayoutContext'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { TopBarPrimaryActionsSlot } from '@/app/components/navigation/topbar-primary-actions'
import { HelpButton } from '@/app/components/ui/help-button'
import { WorkspaceWithAssistant } from '@/app/components/screen-assistant/WorkspaceWithAssistant'
import { CanvasBreadcrumbSlot } from '@/app/components/navigation/canvas-breadcrumb'
import { CanvasLibraryGate } from '@/app/components/canvas/CanvasLibraryGate'
import CanvasPage from '@/app/canvas/page'
import { CanvasEditorScreen } from '@/app/canvas/CanvasEditorScreen'
import { CanvasDemoEditorBoundary } from '@/app/canvas/demo/CanvasDemoEditorBoundary'
import { CanvasEditor } from '@/app/components/canvas/CanvasEditor'
import { NewInstanceButton } from '@/app/components/screen-assistant/NewInstanceButton'
import { canvasControlTheme } from '@/app/components/screen-assistant/pane-control-styles'
import SafariIconFix from '@/app/components/SafariIconFix'
import ids from './identity.json'

function DetailShell({canvasId, version, children}) {
  return <LocalizationProvider preferredLocale="en">
    <SafariIconFix />
    <WorkspaceWithAssistant sidebarWidth={0} topbar={<header className="relative">
      <CanvasBreadcrumbSlot canvasId={canvasId} version={version} />
      {/* The shell's action slot shares the breadcrumb row; it must not add an editor toolbar. */}
      <div className="absolute right-0 top-0 flex"><TopBarPrimaryActionsSlot /><HelpButton /></div>
    </header>}>
      {children}
    </WorkspaceWithAssistant>
  </LocalizationProvider>
}

// This is the host contract, not a Content Creator node or a Next.js route.
// Only the detail prop changes on Edit mode/Done. Never copy editor state here.
function Host() {
  const [detail, setDetail] = useState('compact')
  if (location.pathname === '/canvas') return <LocalizationProvider preferredLocale="en"><LayoutProvider>
    <header><TopBarPrimaryActionsSlot /></header><CanvasPage />
  </LayoutProvider></LocalizationProvider>
  if (location.pathname === `/canvas/${ids.id}`) return <DetailShell canvasId={ids.id}>
    <CanvasLibraryGate><CanvasEditorScreen canvasId={ids.id} /></CanvasLibraryGate>
  </DetailShell>
  if (location.pathname !== '/embedded') throw Error('Unknown fixture document')
  return <main style={{maxWidth: detail === 'compact' ? 626 : undefined, margin: '0 auto'}}>
    <CanvasEditor canvasId={ids.id} surface="embedded" detail={detail}
      onEditMode={() => setDetail('full')} onClose={detail === 'full' ? () => setDetail('compact') : undefined} />
  </main>
}

const demoId = location.pathname.slice('/canvas/'.length)
const version = new URLSearchParams(location.search).get('version') ?? undefined
const root = createRoot(document.getElementById('root'))
if (location.pathname === '/robots') {
  // Geometry only. Same containing block/theme as the Canvas help route, but
  // no workspace providers, conversation, controller or instance creation.
  root.render(<div className={`relative h-dvh ${canvasControlTheme}`}><NewInstanceButton start={() => false} /></div>)
} else root.render(location.pathname.startsWith('/canvas/') && Object.hasOwn(ids.demos,demoId) ?
  <DetailShell canvasId={demoId} version={version}>
    <CanvasDemoEditorBoundary canvasId={demoId} version={version ? Number(version) : undefined}><p>Demo site not selected</p></CanvasDemoEditorBoundary>
  </DetailShell> :
  <AuthContext.Provider value={{user: {id: ids.actor}, isAuthenticated: true, isLoading: false}}>
    <WorkspaceAccessSnapshot><PermissionProvider><ScreenAccessProvider>
      <Host />
    </ScreenAccessProvider></PermissionProvider></WorkspaceAccessSnapshot>
  </AuthContext.Provider>
)
