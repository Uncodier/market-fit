import { getNavigationMenuItems, NAVIGATION_AREAS, NAVIGATION_MENU_AREA_ORDER, type WorkspaceArea } from "./navigation-areas"
import { ADS_SETTINGS_NAV_KEY } from "@/app/settings/ads-settings-config"

export const LAUNCHER_VIEWS = ["role", "stack", "goal", "az"] as const
export type LauncherView = typeof LAUNCHER_VIEWS[number]

interface LauncherGroup {
  titleKey: string
  accentArea: WorkspaceArea
  appKeys: string[]
}

function group(name: string, accentArea: WorkspaceArea, appKeys: string[]): LauncherGroup {
  return { titleKey: `appsLauncher.${name}`, accentArea, appKeys }
}

const roleSections = NAVIGATION_MENU_AREA_ORDER.map(area => ({ area, items: getNavigationMenuItems(area) }))
export const LAUNCHER_APPS = roleSections.flatMap(({ area, items }) => items.map(item => ({ area, item })))

// Only membership is curated. The launcher resolves routes, permissions and tile artwork
// from each app's original navigation entry, even when it belongs to several groups.
export const LAUNCHER_GROUPS: Record<Exclude<LauncherView, "az">, LauncherGroup[]> = {
  role: roleSections.map(({ area, items }) => ({
    titleKey: NAVIGATION_AREAS[area].categoryKey,
    accentArea: area,
    appKeys: items.map(item => item.key),
  })),
  stack: [
    group("stack.inbound", "marketing", ["campaigns", ADS_SETTINGS_NAV_KEY, "segments", "content", "copywriting", "chat", "leads", "reportTraffic"]),
    group("stack.outbound", "sales", ["people", "segments", "activities", "channels", "campaigns", "copywriting", "leads", "controlCenter", "deals", "quotations", "salesContracts", "contractTemplates", "sales"]),
    group("stack.afterSales", "operations", ["chat", "leads", "channels", "orders", "shipments", "controlCenter"]),
    group("stack.retention", "marketing", ["leads", "segments", "campaigns", "promotions", "chat", "reportAnalytics"]),
    group("stack.content", "marketing", ["context", "assets", "canvases", "contentCreator", "teleprompter", "content", "social", "reportSocial"]),
    group("stack.automation", "automation", ["aiWorkspace", "workflows", "agentsConfiguration", "context", "requirements", "channels", "activities", "skills", "connectors", "integrations"]),
    group("stack.commerce", "sales", ["catalog", "commerceSettings", "marketplace", "pos", "modifierGroups", "priceLists", "promotions", "calendar", "reservations", "checkIn", "orders", "subscriptions", "payments", "printers"]),
    group("stack.services", "operations", ["catalog", "calendar", "reservations", "checkIn", "leads"]),
    group("stack.branchOperations", "operations", ["company", "marketplace", "pos", "catalog", "modifierGroups", "orders", "orderLines", "printers", "inventoryTransfers"]),
    group("stack.fulfillment", "operations", ["orders", "orderLines", "shipments", "inventory", "inventoryMovements", "inventoryTransfers", "inventoryMinimums", "controlCenter", "records", "visits", "settingsVisits"]),
    group("stack.coordination", "operations", ["controlCenter", "records", "requirements", "chat", "assets"]),
    group("stack.procurement", "buying", ["suppliers", "purchaseRequests", "procurementApprovals", "procurementTenders", "procurementRules", "purchasesQuotes", "purchasesOrders", "purchasesSubscriptions", "purchasesLibrary", "bills", "procurementSettings"]),
    group("stack.workforce", "hr", ["humanResources", "organizationChart", "recruitment", "hrJobs", "hrApplications", "hrCandidates", "hrInterviews", "hrOffers", "reportRecruitment", "contracts", "attendance", "attendanceSettings", "payroll", "payrollAccountingSettings", "team"]),
    group("stack.finance", "finance", ["sales", "accountsReceivable", "accountsPayable", "transactions", "payments", "journalEntries", "chartOfAccounts", "financeReports", "reportOverview", "reportPerformance", "reportAnalytics", "reportSales", "reportCosts"]),
    group("stack.workspace", "applications", ["profile", "settingsGeneral", "company", "team", "security", "billing", "applicationsDatabase", "applicationsRepositories", "applicationsSecrets", "integrations"]),
  ],
  goal: [
    group("goal.sellOnline", "sales", ["catalog", "marketplace", "priceLists", "promotions", "orders", "shipments"]),
    group("goal.sellInStore", "sales", ["pos", "catalog", "modifierGroups", "inventory", "priceLists", "promotions", "printers", "sales"]),
    group("goal.bookings", "operations", ["reservations", "calendar", "catalog", "checkIn"]),
    group("goal.sellDigital", "sales", ["catalog", "assets", "marketplace", "orders"]),
    group("goal.attractCustomers", "marketing", ["campaigns", "segments", "people", "copywriting", "chat", "leads", "reportTraffic"]),
    group("goal.advertising", "marketing", ["campaigns", ADS_SETTINGS_NAV_KEY, "segments", "copywriting", "contentCreator", "assets", "connectors", "reportCosts", "reportTraffic"]),
    group("goal.automateChannels", "automation", ["channels", "agentsConfiguration", "workflows", "activities", "chat"]),
    group("goal.socialMedia", "marketing", ["social", "content", "contentCreator", "assets", "reportSocial"]),
    group("goal.communityReplies", "operations", ["chat", "social", "leads", "controlCenter"]),
    group("goal.newsletters", "marketing", ["segments", "channels", "copywriting", "content", "contentCreator"]),
    group("goal.prospect", "sales", ["people", "segments", "leads", "activities", "channels", "chat", "controlCenter"]),
    group("goal.promotionsAndPricing", "marketing", ["promotions", "priceLists", "catalog", "leads", "campaigns"]),
    group("goal.closeDeals", "sales", ["leads", "chat", "deals", "quotations", "salesContracts", "contractTemplates", "sales"]),
    group("goal.publishContent", "marketing", ["assets", "canvases", "contentCreator", "teleprompter", "copywriting", "content", "social", "reportSocial"]),
    group("goal.fulfillOrders", "operations", ["orders", "orderLines", "shipments", "controlCenter", "printers"]),
    group("goal.restock", "operations", ["inventory", "inventoryMovements", "inventoryTransfers", "inventoryMinimums", "commerceSettings", "purchaseRequests", "purchasesOrders"]),
    group("goal.buySupplies", "buying", ["suppliers", "purchaseRequests", "procurementTenders", "purchasesQuotes", "procurementApprovals", "purchasesOrders", "procurementRules", "procurementSettings", "purchasesLibrary"]),
    group("goal.runTenders", "buying", ["procurementTenders", "suppliers", "purchaseRequests", "purchasesQuotes", "procurementApprovals", "purchasesOrders"]),
    group("goal.manageRenewals", "sales", ["subscriptions", "salesContracts", "leads", "sales", "accountsReceivable"]),
    group("goal.collectPayments", "finance", ["accountsReceivable", "sales", "leads"]),
    group("goal.withdrawFunds", "finance", ["payments"]),
    group("goal.paySuppliers", "buying", ["suppliers", "bills", "purchasesSubscriptions", "accountsPayable", "transactions"]),
    group("goal.balanceBooks", "finance", ["transactions", "journalEntries", "chartOfAccounts", "financeReports"]),
    group("goal.measurePerformance", "reports", ["reportOverview", "reportPerformance", "reportSales", "reportAnalytics", "reportTraffic", "reportSocial", "reportCosts", "reportRecruitment"]),
    group("goal.manageVisits", "operations", ["visits", "settingsVisits", "records"]),
    group("goal.hire", "hr", ["recruitment", "hrJobs", "hrApplications", "hrCandidates", "hrInterviews", "hrOffers", "humanResources", "organizationChart", "contracts"]),
    group("goal.runPayroll", "hr", ["organizationChart", "contracts", "attendance", "attendanceSettings", "payroll", "payrollAccountingSettings"]),
    group("goal.automateWork", "automation", ["workflows", "aiWorkspace", "agentsConfiguration", "context", "requirements", "channels", "activities", "skills", "connectors"]),
    group("goal.buildApps", "applications", ["requirements", "aiWorkspace", "applicationsRepositories", "applicationsDatabase", "applicationsSecrets"]),
    group("goal.connectApps", "applications", ["integrations", "connectors", "applicationsSecrets"]),
    group("goal.manageWorkspace", "settings", ["profile", "settingsGeneral", "company", "team", "security", "billing"]),
  ],
}