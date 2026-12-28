import { isReportId, type ReportId } from '@/app/dashboard/report-sections'
import { NAVIGATION_AREAS } from '@/app/config/navigation-areas'
import { resolveSettingsSegment } from '@/app/settings/settings-navigation'
import { getNavKeyForPath } from '@/lib/auth/screen-access'
import { automationFaqs } from './faq-automation'
import { buyingFinanceFaqs } from './faq-buying-finance'
import { commerceFaqs } from './faq-commerce'
import { commerceDetailFaqs, commerceDetailRoutes } from './faq-commerce-details'
import { operationsFaqs } from './faq-operations'
import { reportsSettingsFaqs } from './faq-reports-settings'
import { workspaceFaqs } from './faq-workspace'
import { routeFaqs } from './faq-route-variants'
import { faq, type ScreenFaq } from './faq-types'

export const screenFaqCatalog = { ...automationFaqs, ...buyingFinanceFaqs, ...commerceFaqs, ...commerceDetailFaqs, ...operationsFaqs, ...reportsSettingsFaqs, ...workspaceFaqs, ...routeFaqs }
const faqs = screenFaqCatalog
type FaqKey = keyof typeof faqs
const navigationPaths = new Set(Object.values(NAVIGATION_AREAS).flatMap(area => area.items.map(item => item.href)))

const reports: Record<ReportId, FaqKey> = {
  performance: 'reportPerformance', overview: 'reportOverview', analytics: 'reportAnalytics',
  traffic: 'reportTraffic', costs: 'reportCosts', sales: 'reportSales', social: 'reportSocial',
  recruitment: 'reportRecruitment',
}

const additionalRoutes: Partial<Record<string, readonly [key: FaqKey, navKey?: string]>> = {
  '/projects': ['projects'], '/create-site': ['createSite'], '/onboarding': ['onboarding'],
  '/profile': ['profile'], '/notifications': ['notifications'], '/sales-home': ['salesHome'],
  '/applications': ['applicationsDatabase', 'applicationsDatabase'], '/hr': ['hr'], '/clock': ['clock'], '/experiments': ['experiments'],
  '/clock/live': ['clockPreview'], '/clock/payslips': ['clockPayslips'],
  '/agents/new': ['agentDraft', 'agentsConfiguration'], '/content/deepResearch': ['researchPreview', 'content'],
  '/connectors/callback': ['connectorCallback', 'connectors'], '/reservations/new': ['reservations', 'reservations'],
  '/visits/new': ['visits', 'visits'],
  '/attendance/timesheets': ['attendanceTimesheets', 'attendance'],
  '/attendance/corrections': ['attendanceCorrections', 'attendance'],
  '/attendance/open-shifts': ['attendanceOpenShifts', 'attendance'],
  '/payroll/accounting': ['payrollAccounting', 'payroll'], '/payroll/settings': ['payrollSettings', 'payroll'],
  '/settings/tenders': ['procurementSettings', 'procurementSettings'],
  '/settings/location-access': ['team', 'team'], '/settings/social_network': ['socialCallback', 'social'],
}

// Sidebar active-state matching intentionally includes arbitrary descendants. Help must not:
// a command log, an OAuth callback and a list can share an active sidebar item but not its controls.
const details: readonly (readonly [RegExp, FaqKey, string?])[] = [
  ...commerceDetailRoutes,
  [/^\/canvas\/[^/]+$/, 'canvasEditor', 'canvases'], [/^\/employee\/[^/]+$/, 'employee', 'organizationChart'],
  [/^\/companies\/[^/]+$/, 'companyProfile', 'people'], [/^\/hr\/dossier\/[^/]+$/, 'privateDossier', 'organizationChart'],
  [/^\/agents\/tools\/[^/]+$/, 'toolLog', 'agentsConfiguration'], [/^\/agents\/[^/]+\/connectors$/, 'agentTools', 'agentsConfiguration'],
  [/^\/agents\/[^/]+\/[^/]+$/, 'commandDetail', 'agentsConfiguration'], [/^\/agents\/[^/]+$/, 'agentsConfiguration', 'agentsConfiguration'],
  [/^\/applications\/database\/[^/]+$/, 'tableExplorer', 'applicationsDatabase'], [/^\/applications\/repositories\/[^/]+$/, 'codeArchive', 'applicationsRepositories'],
  [/^\/records\/[^/]+$/, 'recordDetail', 'records'], [/^\/control-center\/[^/]+$/, 'taskDetail', 'controlCenter'],
  [/^\/experiments\/[^/]+$/, 'experimentDetail'], [/^\/shipments\/[^/]+$/, 'shipmentDetail', 'shipments'],
  [/^\/inventory\/movements\/[^/]+$/, 'inventoryTransfers', 'inventoryTransfers'], [/^\/inventory\/minimums\/[^/]+$/, 'inventoryMinimums', 'inventoryMinimums'],
  [/^\/hr\/contracts\/[^/]+$/, 'contracts', 'contracts'],
  [/^\/hr\/jobs\/[^/]+$/, 'hrJobs', 'hrJobs'],
  [/^\/contracts\/templates(?:\/[^/]+)?$/, 'contractTemplates', 'contractTemplates'],
  [/^\/contracts\/[^/]+$/, 'salesContracts', 'salesContracts'],
]
const sharedDetailKeys = new Set<FaqKey>(['orders', 'requirements', 'campaigns', 'segments', 'content', 'connectors', 'teleprompter', 'chat'])

// The ordinary iframe receives a guide key, not the parent page URL. Resolve its Team
// permission key from the same route definitions instead of trusting a second URL parameter.
const navByGuide = new Map<string, string>(Object.values(NAVIGATION_AREAS).flatMap(area => area.items.map(item => [item.key, item.key] as const)))
for (const route of Object.values(additionalRoutes)) if (route?.[1]) navByGuide.set(route[0], route[1])
for (const [, key, navKey] of details) if (navKey) navByGuide.set(key, navKey)
export function getHelpNavKey(key: string | null) { return key ? navByGuide.get(key) : undefined }

export type HelpScreen = { key: FaqKey; faq: ScreenFaq; navKey?: string; assistantMode: boolean }

function screen(key: FaqKey, navKey?: string): HelpScreen {
  // Never embed Robots inside its own conversation. A Canvas tool grant is not required for ordinary Ask.
  return { key, faq: faqs[key], navKey, assistantMode: key !== 'robots' }
}

/** Public help text only. The key never becomes a conversation instruction or authorization input. */
export function getEmbeddedFaq(key: string | null): ScreenFaq {
  return key && Object.prototype.hasOwnProperty.call(faqs, key) ? faqs[key as FaqKey] : generalFaq
}

/** Resolve the same workspace destination across filters and detail URLs. Shared routes have distinct modes. */
export function getHelpScreen(pathname: string, params: URLSearchParams): HelpScreen | null {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path === '/robots' || (/^\/robots\/[^/]+$/.test(path) && path !== '/robots/private-answer')) {
    const mode = params.get('mode')
    if (mode === 'imprenta') return screen('contentCreator', 'contentCreator')
    if (mode === 'workflow') return screen('workflows', 'workflows')
    return screen('robots', 'robots')
  }
  if (path === '/dashboard') {
    const tab = params.get('tab')
    if (tab === 'onboarding') return screen('onboarding')
    const key = reports[isReportId(tab) ? tab : 'performance']
    return screen(key, key)
  }
  if (path === '/settings') {
    const tab = resolveSettingsSegment(params.get('tab') || params.get('segment')) ?? 'general'
    if (tab === 'tenders') return screen('procurementSettings', 'procurementSettings')
    if (tab === 'attendance') return screen('attendanceSettings', 'attendanceSettings')
    if (tab === 'payroll') return screen('payrollSettings', 'payroll')
    params = new URLSearchParams(params)
    params.set('tab', tab)
  }
  if (path === '/attendance') {
    if (params.get('view') === 'shifts') return screen('attendanceOpenShifts', 'attendance')
    if (params.get('view') === 'corrections') return screen('attendanceCorrections', 'attendance')
  }
  if (/^\/agents\/[^/]+$/.test(path) && path !== '/agents/new' && params.get('tab') === 'connectors') return screen('agentTools', 'agentsConfiguration')
  const extra = Object.hasOwn(additionalRoutes, path) ? additionalRoutes[path] : undefined
  if (extra) return screen(...extra)
  for (const [pattern, key, navKey] of details) if (pattern.test(path)) return screen(key, navKey)

  const key = getNavKeyForPath(path, params)
  if (!key || !Object.hasOwn(faqs, key)) return null
  if (!navigationPaths.has(path) && !(sharedDetailKeys.has(key as FaqKey) && /^\/[^/]+\/[^/]+$/.test(path))) return null
  return screen(key as FaqKey, key)
}

export const generalFaq = faq('your workspace',
  ['Find a missing record or action', ['Verify your current workspace and clear filters that might be hiding it.', 'Check your role and location access before creating a duplicate.']],
  ['Find a workspace tool that is not in the sidebar', ['Open the Apps launcher and choose the area for your task.', 'Open the module and use Help for its own step-by-step guides.']])