/**
 * Menu-only grouping. Routes stay canonical (no URL prefixes for areas).
 *
 * Reports and Finance: each entry is its own destination — dashboard tabs via `?tab=` or standalone `/costs` / `/finance`.
 */

import { ADS_SETTINGS_NAV_KEY, ADS_SETTINGS_TAB, getAdsSettingsTitle } from "@/app/settings/ads-settings-config"

export type WorkspaceArea = "marketing" | "sales" | "operations" | "hr" | "buying" | "automation" | "applications" | "finance" | "reports" | "settings"

/** Middle sidebar (scroll): Marketing, Sales, Operations, HR, Buying, Finance, Reports */
export const SIDEBAR_SCROLL_AREA_ORDER: WorkspaceArea[] = [
  "marketing",
  "sales",
  "operations",
  "hr",
  "buying",
  "finance",
  "reports",
]

/** Bottom sidebar above Configuration */
export const SIDEBAR_AUTOMATION_AREA_ORDER: WorkspaceArea[] = [
  "applications",
  "automation",
]

/** Apps launcher and navigation modal sections, including Settings. */
export const NAVIGATION_MENU_AREA_ORDER: WorkspaceArea[] = [
  "marketing",
  "sales",
  "operations",
  "hr",
  "buying",
  "automation",
  "finance",
  "reports",
  "applications",
  "settings",
]

/** Same as the launcher; kept for screen-access matching. */
export const ALL_NAV_AREA_ORDER: WorkspaceArea[] = NAVIGATION_MENU_AREA_ORDER

export interface AreaNavItem {
  /** Stable id for i18n / emoji map */
  key: string
  /** Path without query (e.g. `/dashboard`, `/costs`) */
  href: string
  /** A separate destination that still inherits its original screen's block. */
  parentScreenKey?: string
  /** When set, navigation uses `/dashboard?tab=…` and active state matches this tab */
  dashboardTab?: string
  /** When set with `/settings`, link and active state use `?tab=` on the settings page */
  settingsTab?: string
  /** When set with `/robots`, link and active state use `?mode=` (Content Creator canvas) */
  robotsMode?: string
  /** When true, item won't be rendered in the sidebar menu */
  hidden?: boolean
}

export const NAVIGATION_AREAS: Record<
  WorkspaceArea,
  { categoryKey: string; items: AreaNavItem[] }
> = {
  marketing: {
    categoryKey: "layout.category.marketing",
    items: [
      { key: "campaigns", href: "/campaigns" },
      { key: ADS_SETTINGS_NAV_KEY, href: "/settings", settingsTab: ADS_SETTINGS_TAB, parentScreenKey: "connectors" },
      { key: "segments", href: "/segments" },
      { key: "promotions", href: "/promotions" },
      { key: "content", href: "/content" },
      { key: "teleprompter", href: "/teleprompter", parentScreenKey: "content" },
      { key: "contentCreator", href: "/robots", robotsMode: "imprenta" },
      { key: "canvases", href: "/canvas" },
      { key: "assets", href: "/assets" },
    ],
  },
  sales: {
    categoryKey: "layout.category.sales",
    items: [
      { key: "salesHome", href: "/sales-home", hidden: true },
      { key: "pos", href: "/pos" },
      { key: "checkIn", href: "/pos/check-in" },
      { key: "catalog", href: "/catalog" },
      { key: "priceLists", href: "/price-lists" },
      { key: "subscriptions", href: "/subscriptions" },
      { key: "accountsReceivable", href: "/accounts-receivable" },
      { key: "sales", href: "/sales" },
      { key: "leads", href: "/leads" },
      { key: "deals", href: "/deals" },
      { key: "quotations", href: "/quotations" },
      { key: "salesContracts", href: "/contracts" },
      { key: "contractTemplates", href: "/contracts/templates", parentScreenKey: "salesContracts" },
      { key: "copywriting", href: "/copywriting" },
      { key: "people", href: "/people" },
    ],
  },
  operations: {
    categoryKey: "layout.category.operations",
    items: [
      { key: "chat", href: "/chat" },
      { key: "records", href: "/records" },
      { key: "orders", href: "/orders" },
      { key: "orderLines", href: "/order-lines" },
      { key: "modifierGroups", href: "/catalog/modifier-groups" },
      { key: "shipments", href: "/shipments" },
      { key: "controlCenter", href: "/control-center" },
      { key: "reservations", href: "/reservations" },
      { key: "visits", href: "/visits" },
      { key: "inventory", href: "/inventory" },
      { key: "inventoryMovements", href: "/inventory/movements" },
      { key: "inventoryTransfers", href: "/inventory/transfers" },
      { key: "inventoryMinimums", href: "/inventory/minimums" },
      { key: "printers", href: "/settings", settingsTab: "printers" },
    ],
  },
  hr: {
    categoryKey: "layout.category.hr",
    items: [
      { key: "humanResources", href: "/hr" },
      { key: "payroll", href: "/payroll" },
      { key: "organizationChart", href: "/organization-chart" },
      { key: "recruitment", href: "/hr/recruitment" },
      { key: "hrJobs", href: "/hr/jobs", parentScreenKey: "recruitment" },
      { key: "hrApplications", href: "/hr/applications", parentScreenKey: "recruitment" },
      { key: "hrCandidates", href: "/hr/candidates", parentScreenKey: "recruitment" },
      { key: "hrInterviews", href: "/hr/interviews", parentScreenKey: "recruitment" },
      { key: "hrOffers", href: "/hr/offers", parentScreenKey: "recruitment" },
      { key: "contracts", href: "/hr/contracts" },
      { key: "attendance", href: "/attendance" },
    ],
  },
  buying: {
    categoryKey: "layout.category.buying",
    items: [
      { key: "suppliers", href: "/suppliers" },
      { key: "purchaseRequests", href: "/purchases/requests" },
      { key: "procurementApprovals", href: "/purchases/procurement/approvals" },
      { key: "procurementTenders", href: "/purchases/tenders" },
      { key: "procurementRules", href: "/purchases/rules" },
      { key: "bills", href: "/bills" },
      { key: "accountsPayable", href: "/accounts-payable" },
      { key: "transactions", href: "/transactions" },
      { key: "purchasesOrders", href: "/purchases/orders" },
      { key: "purchasesSubscriptions", href: "/purchases/subscriptions" },
      { key: "purchasesQuotes", href: "/purchases/quotes" },
      { key: "purchasesLibrary", href: "/purchases/library" },
    ],
  },
  automation: {
    categoryKey: "layout.category.automation",
    items: [
      { key: "context", href: "/context" },
      { key: "agentsConfiguration", href: "/agents" },
      { key: "requirements", href: "/requirements" },
      { key: "channels", href: "/settings", settingsTab: "channels" },
      { key: "activities", href: "/settings", settingsTab: "activities" },
      { key: "skills", href: "/skills" },
      { key: "connectors", href: "/connectors" },
      { key: "workflows", href: "/robots", robotsMode: "workflow" },
    ],
  },
  applications: {
    categoryKey: "layout.category.applications",
    items: [
      { key: "applicationsDatabase", href: "/applications/database" },
      { key: "applicationsRepositories", href: "/applications/repositories" },
      { key: "applicationsSecrets", href: "/settings", settingsTab: "secrets" },
    ],
  },
  finance: {
    categoryKey: "layout.category.finance",
    items: [
      { key: "financeReports", href: "/finance" },
      { key: "journalEntries", href: "/accounting/entries" },
      { key: "chartOfAccounts", href: "/accounting" },
      { key: "payments", href: "/payments" },
    ],
  },
  reports: {
    categoryKey: "layout.category.reports",
    items: [
      { key: "reportPerformance", href: "/dashboard", dashboardTab: "performance" },
      { key: "reportOverview", href: "/dashboard", dashboardTab: "overview" },
      { key: "reportAnalytics", href: "/dashboard", dashboardTab: "analytics" },
      { key: "reportTraffic", href: "/dashboard", dashboardTab: "traffic" },
      { key: "reportCosts", href: "/costs" },
      { key: "reportSales", href: "/dashboard", dashboardTab: "sales" },
      { key: "reportSocial", href: "/dashboard", dashboardTab: "social" },
      { key: "reportRecruitment", href: "/dashboard", dashboardTab: "recruitment", parentScreenKey: "recruitment" },
    ],
  },
  settings: {
    categoryKey: "layout.category.settings",
    items: [
      { key: "settingsGeneral", href: "/settings", settingsTab: "general" },
      { key: "procurementSettings", href: "/settings/procurement" },
      { key: "company", href: "/settings", settingsTab: "company" },
      { key: "commerceSettings", href: "/settings", settingsTab: "commerce" },
      { key: "marketplace", href: "/settings", settingsTab: "marketplace" },
      { key: "settingsVisits", href: "/settings", settingsTab: "visits" },
      { key: "team", href: "/settings", settingsTab: "team" },
      { key: "attendanceSettings", href: "/attendance/settings", parentScreenKey: "attendance" },
      { key: "payrollAccountingSettings", href: "/settings", settingsTab: "payroll-accounting", parentScreenKey: "payroll" },
      { key: "calendar", href: "/settings", settingsTab: "calendar" },
      { key: "social", href: "/settings", settingsTab: "social" },
      { key: "integrations", href: "/integrations" },
      { key: "billing", href: "/billing" },
      { key: "security", href: "/security" },
    ],
  },
}

/**
 * Items shown in the apps launcher. AI Workspace has its own sidebar access,
 * so add it only to the Automation section of `/navigation`.
 * Profile is an account destination, placed first in the launcher's Settings.
 */
export function getNavigationMenuItems(area: WorkspaceArea): AreaNavItem[] {
  const visibleItems = NAVIGATION_AREAS[area].items.filter((item) => !item.hidden)
  if (area === "settings") return [{ key: "profile", href: "/profile" }, ...visibleItems]
  if (area !== "automation") return visibleItems

  return [{ key: "aiWorkspace", href: "/robots" }, ...visibleItems]
}

/** Resolve an app from the launcher view, including launcher-only regrouping. */
export function findNavigationMenuItem(
  itemKey: string,
): { area: WorkspaceArea; item: AreaNavItem } | undefined {
  for (const area of NAVIGATION_MENU_AREA_ORDER) {
    const item = getNavigationMenuItems(area).find(
      (candidate) => candidate.key === itemKey,
    )
    if (item) return { area, item }
  }
  return undefined
}

export function buildNavItemHref(
  item: AreaNavItem,
  currentSearch?: URLSearchParams | string
): string {
  const p = new URLSearchParams(
    typeof currentSearch === "string"
      ? currentSearch
      : currentSearch?.toString() ?? ""
  )
  const isArtifact = p.get("artifact") === "true"

  let baseHref = item.href
  const queryParams = new URLSearchParams()
  
  if (isArtifact) {
    queryParams.set("artifact", "true")
  }

  if (item.dashboardTab) {
    baseHref = "/dashboard"
    queryParams.set("tab", item.dashboardTab)
  } else if (item.settingsTab) {
    baseHref = "/settings"
    queryParams.set("tab", item.settingsTab)
    queryParams.set("settingsNav", "hidden")
  } else if (item.robotsMode) {
    baseHref = "/robots"
    p.delete("settingsNav")
    p.set("mode", item.robotsMode)
    if (isArtifact) p.set("artifact", "true")
    const q = p.toString()
    return q ? `/robots?${q}` : `/robots?mode=${item.robotsMode}`
  }

  const qs = queryParams.toString()
  return qs ? `${baseHref}?${qs}` : baseHref
}

/** Active state for sidebar items (pathname from `usePathname`, searchParams from `useSearchParams`). */
export function getInventoryNavKey(pathname: string): string | null {
  const path = pathname.split(/[?#]/)[0]
  if (path.startsWith("/inventory/movements/")) return "inventoryTransfers"
  const routes = NAVIGATION_AREAS.operations.items.filter(item => item.href === "/inventory" || item.href.startsWith("/inventory/"))
    .sort((a, b) => b.href.length - a.href.length)
  return routes.find(item => path === item.href || path.startsWith(`${item.href}/`))?.key ?? null
}

const childScreens = Object.values(NAVIGATION_AREAS).flatMap(area => area.items.filter(item => item.parentScreenKey))
const parentByKey = new Map(childScreens.map(item => [item.key, item.parentScreenKey]))

export function getParentScreenKey(key: string) {
  return parentByKey.get(key)
}

export function isEmployeeProfilePath(pathname: string): boolean {
  return /^\/employee\/[^/]+\/?$/.test(pathname)
}

export function isNavItemActive(
  item: AreaNavItem,
  pathname: string,
  searchParams: URLSearchParams
): boolean {
  return matchesNavItemRoute(item, pathname, searchParams) &&
    !childScreens.some(child => child.parentScreenKey === item.key && matchesNavItemRoute(child, pathname, searchParams))
}

function matchesNavItemRoute(item: AreaNavItem, pathname: string, searchParams: URLSearchParams): boolean {
  if (item.key === "humanResources") return pathname === item.href || pathname === `${item.href}/`
  if (item.key === "organizationChart" && isEmployeeProfilePath(pathname)) return true
  if (item.href === "/inventory" || item.href.startsWith("/inventory/")) {
    return getInventoryNavKey(pathname) === item.key
  }
  if (item.key === "catalog" &&
      (pathname === "/catalog/modifier-groups" || pathname.startsWith("/catalog/modifier-groups/"))) {
    return false
  }
  if (item.key === "reportCosts" && pathname === "/dashboard" && searchParams.get("tab") === "costs") return true
  if (item.dashboardTab) {
    if (!pathname.startsWith("/dashboard")) return false
    const cur = searchParams.get("tab")
    if (item.dashboardTab === "performance") {
      return !cur || cur === "performance"
    }
    return cur === item.dashboardTab
  }
  if (item.settingsTab) {
    if (pathname !== "/settings") return false
    const cur = searchParams.get("tab")
    if (item.settingsTab === "general") {
      return !cur || cur === "general"
    }
    return cur === item.settingsTab
  }
  if (item.robotsMode) {
    if (!pathname.startsWith("/robots")) return false
    return searchParams.get("mode") === item.robotsMode
  }
  if (!item.href) return false
  if (pathname === item.href) return true
  if (pathname.startsWith(item.href + '/')) return true
  if (pathname.startsWith(item.href + '?')) return true
  return false
}

export function isAreaActive(
  area: WorkspaceArea,
  pathname: string,
  searchParams: URLSearchParams
): boolean {
  return NAVIGATION_AREAS[area].items.some((item) =>
    isNavItemActive(item, pathname, searchParams)
  )
}

export function getModuleArea(itemKey: string): WorkspaceArea | undefined {
  for (const [area, config] of Object.entries(NAVIGATION_AREAS)) {
    if (config.items.some((item) => item.key === itemKey)) {
      return area as WorkspaceArea
    }
  }
  return undefined
}

export const SETTINGS_NAV_KEYS = new Set(
  NAVIGATION_AREAS.settings.items.map((item) => item.key)
)

export function isSettingsNavKey(key: string): boolean {
  return SETTINGS_NAV_KEYS.has(key)
}

const CONFIGURATION_PATH_PREFIXES = ["/integrations", "/billing", "/security", "/onboarding", "/navigation", "/attendance/settings"]
const SHORTCUT_ELIGIBLE_SETTINGS_TABS = new Set(["printers", "channels", "activities", ADS_SETTINGS_TAB])

/** Bottom Configuration section — do not pin these as sidebar shortcuts. */
export function isConfigurationNavPath(
  pathname: string,
  searchParams?: URLSearchParams
): boolean {
  if (!pathname) return false
  if (
    CONFIGURATION_PATH_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    )
  ) {
    return true
  }
  if (!pathname.startsWith("/settings")) return false
  const tab = searchParams?.get("tab")
  if (tab && SHORTCUT_ELIGIBLE_SETTINGS_TABS.has(tab)) return false
  return true
}

export function getNavItemTitle(item: AreaNavItem, t: (k: string) => string): string {
  if (item.key === ADS_SETTINGS_NAV_KEY) return getAdsSettingsTitle(t)
  if (item.key === "inventoryMovements") return "Inventory Ledger"
  if (item.key === "inventoryTransfers") return "Inventory Transfers"
  if (item.key === "modifierGroups") {
    const key = "catalog.modifiers.groupsTitle"
    const title = t(key)
    return title && title !== key ? title : "Modifier groups"
  }
  if (item.key === 'inventoryMinimums') return t('procurement.policy.page.minimums') === 'procurement.policy.page.minimums' ? 'Inventory minimums' : t('procurement.policy.page.minimums');
  const procurementKeys: Record<string, string> = { procurementRules: 'rules', suppliers: 'suppliers', purchaseRequests: 'requests', procurementApprovals: 'approvals', procurementTenders: 'tenders', procurementSettings: 'procurement' }
  if (procurementKeys[item.key]) {
    const key = `procurement.navigation.${procurementKeys[item.key]}`
    const translated = t(key)
    if (translated !== key) return translated
  }
  if (item.dashboardTab) {
    const key = `dashboard.tabs.${item.dashboardTab}`
    const translation = t(key)
    return translation === key ? item.dashboardTab : translation
  }
  const sidebarKey = `layout.sidebar.${item.key}`
  const sidebarTitle = t(sidebarKey)
  if (sidebarTitle !== sidebarKey) return sidebarTitle
  if (item.key === "teleprompter") return "Teleprompter"
  if (item.key === "canvases") return "Canvas"
  if (item.key === "leads") return "Customers"
  if (item.key === "aiWorkspace") {
    const translation = t("layout.sidebar.agents")
    return translation === "layout.sidebar.agents" ? "AI Workspace" : translation
  }
  if (item.key === "salesHome") return "Home"
  if (item.key === "salesContracts") return "Contracts"
  if (item.key === "contractTemplates") return "Contract Templates"
  if (item.key === "procurementRules") return "Procurement Rules"
  if (item.key === "suppliers") return "Suppliers"
  if (item.key === "purchaseRequests") return "Purchase Requests"
  if (item.key === "procurementApprovals") return "Approvals"
  if (item.key === "procurementTenders") return "Tenders"
  if (item.key === "procurementSettings") return "Procurement"
  if (item.key === "accountsReceivable") return "Accounts Receivable"
  if (item.key === "accountsPayable") return "Accounts Payable"
  if (item.settingsTab) {
    const tabKey = `settings.tabs.${item.settingsTab}`
    const tabTitle = t(tabKey)
    if (tabTitle !== tabKey) return tabTitle
  }
  if (item.key === "channels") {
    const translation = t("settings.tabs.channels")
    return translation === "settings.tabs.channels" ? "Agent Channels" : translation
  }
  if (item.key === "skills") {
    const translation = t("settings.tabs.skills")
    return translation === "settings.tabs.skills" ? "Code agent skills" : translation
  }
  if (item.key === "reportCosts") {
    const translation = t("layout.sidebar.costs")
    return translation === "layout.sidebar.costs" ? "Cost reports" : translation
  }
  if (item.key === "contentCreator") {
    const translation = t("layout.sidebar.imprenta")
    return translation === "layout.sidebar.imprenta" ? "Content Creator" : translation
  }
  if (item.key === "workflows") {
    const translation = t("layout.sidebar.workflows")
    return translation === "layout.sidebar.workflows" ? "Workflows" : translation
  }
  return item.key
}
