import { lazy, type ReactNode } from 'react'
import { startupScreen } from './startup-screens'

const WorkspaceScreenFrame = lazy(() => import('./WorkspaceScreenFrame').then(m => ({ default: m.WorkspaceScreenFrame })))
const Details = lazy(() => import('./detail-shapes'))
const Secondary = lazy(() => import('./secondary-shape'))
const Settings = lazy(() => import('./tab-shapes').then(m => ({ default: m.SettingsShape })))
const Report = lazy(() => import('./report-shape').then(m => ({ default: m.ReportShape })))
const Robots = lazy(() => import('./robots-shape'))

const secondary = new Set([
  '/pos', '/pos/check-in', '/chat', '/canvas',
  '/people', '/finance', '/payments', '/accounting',
  '/accounting/entries', '/accounts-receivable', '/accounts-payable', '/sales',
  '/transactions', '/sales-home', '/profile', '/billing',
  '/context', '/integrations', '/security', '/skills',
  '/connectors', '/connectors/callback', '/hr', '/organization-chart',
  '/contracts', '/contracts/templates', '/hr/contracts', '/hr/recruitment', '/hr/jobs',
  '/hr/applications', '/hr/candidates', '/hr/interviews', '/hr/offers',
  '/attendance', '/attendance/corrections', '/attendance/open-shifts',
  '/attendance/timesheets', '/payroll', '/payroll/accounting', '/applications',
  '/applications/database', '/applications/repositories', '/notifications', '/experiments',
  '/copywriting', '/content/deepResearch', '/onboarding', '/visits',
  '/visits/new', '/records/shared', '/inventory/minimums', '/purchases/orders',
  '/purchases/procurement/approvals', '/purchases/quotes', '/purchases/subscriptions', '/purchases/rules',
  '/purchases/library',
])

type Query = Pick<URLSearchParams, 'get'>

// Visual selection only. Never use a normalized URL to authorize a private read.
export function workspaceShellContent(path: string, query: Query): ReactNode {
  if (query.get('artifact') === 'true') return null
  const screen = startupScreen(path, '')
  if (screen) return <WorkspaceScreenFrame screen={screen} />
  const tab = query.get('tab')
  switch (path) {
    case '/robots': return query.get('mode') === 'workflow' ? <WorkspaceScreenFrame screen="workflows" /> : <Robots mode={query.get('mode')} />
    case '/dashboard':
    case '/costs': return <Report tab={path === '/costs' ? 'costs' : tab} section={query.get('section')} />
    case '/settings': return <Settings tab={tab || query.get('segment')} sidebar={query.get('settingsNav') !== 'hidden'} />
    case '/settings/location-access': return <Settings tab="team" sidebar />
    case '/settings/procurement':
    case '/settings/tenders': return <Settings tab="tenders" />
    case '/settings/social_network': return <Settings tab="social" />
    case '/attendance/settings': return <Settings tab="attendance" />
    case '/payroll/settings': return <Settings tab="payroll" />
    case '/reservations/new': return <WorkspaceScreenFrame screen="reservations" />
    default: return secondary.has(path) ? <Secondary path={path} tab={tab} view={query.get('view')}
      clause={query.get('kind') === 'clause'} pending={query.get('pending') !== null}/> : <Details path={path} />
  }
}
