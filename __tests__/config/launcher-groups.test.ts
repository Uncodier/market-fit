import { LAUNCHER_GROUPS, LAUNCHER_VIEWS } from "@/app/config/launcher-groups"
import { getNavigationMenuItems, NAVIGATION_AREAS, NAVIGATION_MENU_AREA_ORDER } from "@/app/config/navigation-areas"
import { rawLocaleMessages } from "@/app/context/locale-catalog"

test("the role view keeps the launcher's section and app order", () => {
  expect(LAUNCHER_GROUPS.role.map(group => group.titleKey)).toEqual(
    NAVIGATION_MENU_AREA_ORDER.map(area => NAVIGATION_AREAS[area].categoryKey),
  )
  expect(LAUNCHER_GROUPS.role.map(group => group.appKeys)).toEqual(
    NAVIGATION_MENU_AREA_ORDER.map(area => getNavigationMenuItems(area).map(item => item.key)),
  )
})

test.each(["stack", "goal"] as const)("%s covers exactly the launcher catalog, with repeats only across groups", view => {
  const catalog = new Set(NAVIGATION_MENU_AREA_ORDER.flatMap(area => getNavigationMenuItems(area).map(item => item.key)))
  const groups = LAUNCHER_GROUPS[view]
  expect(new Set(groups.map(group => group.titleKey)).size).toBe(groups.length)
  const keys = groups.flatMap(group => group.appKeys)
  expect(new Set(keys)).toEqual(catalog)
  expect(keys.length).toBeGreaterThan(catalog.size)
  for (const { appKeys } of groups) {
    expect(new Set(appKeys).size).toBe(appKeys.length)
  }
})

test.each([
  ["stack", "afterSales", ["chat", "orders", "shipments", "controlCenter"]],
  ["stack", "retention", ["segments", "promotions", "reportAnalytics"]],
  ["stack", "services", ["calendar", "reservations", "checkIn"]],
  ["stack", "branchOperations", ["company", "marketplace", "pos", "orderLines", "inventoryTransfers"]],
  ["stack", "coordination", ["controlCenter", "records", "requirements"]],
  ["stack", "outbound", ["activities", "channels", "controlCenter"]],
  ["goal", "prospect", ["people", "leads", "controlCenter"]],
  ["goal", "advertising", ["campaigns", "segments", "copywriting", "reportCosts", "reportTraffic"]],
  ["goal", "automateChannels", ["channels", "agentsConfiguration", "workflows"]],
  ["goal", "socialMedia", ["social", "contentCreator", "reportSocial"]],
  ["goal", "communityReplies", ["chat", "social"]],
  ["goal", "newsletters", ["segments", "channels", "contentCreator"]],
  ["goal", "sellDigital", ["catalog", "marketplace", "orders"]],
  ["goal", "manageRenewals", ["subscriptions", "accountsReceivable"]],
  ["goal", "promotionsAndPricing", ["promotions", "priceLists", "leads"]],
  ["goal", "runTenders", ["procurementTenders", "purchasesQuotes", "procurementApprovals"]],
  ["goal", "buildApps", ["requirements", "aiWorkspace", "applicationsRepositories"]],
  ["goal", "connectApps", ["integrations", "connectors"]],
] as const)("%s.%s includes the tools for the workflow", (view, key, apps) => {
  const group = LAUNCHER_GROUPS[view].find(group => group.titleKey === `appsLauncher.${view}.${key}`)
  expect(group?.appKeys).toEqual(expect.arrayContaining([...apps]))
})

test("all new tabs and group titles have labels in every supported language", () => {
  const keys = ["appsLauncher.groupBy", "appsLauncher.noMatches", ...LAUNCHER_VIEWS.map(view => `appsLauncher.${view}`),
    ...[...LAUNCHER_GROUPS.stack, ...LAUNCHER_GROUPS.goal].map(group => group.titleKey)]
  for (const messages of Object.values(rawLocaleMessages)) {
    for (const key of keys) expect(messages[key]).toBeTruthy()
  }
})