import { NAVIGATION_AREAS, buildNavItemHref } from '@/app/config/navigation-areas'
import { getHelpScreen } from '@/app/components/screen-assistant/screen-faqs'

function resolve(href: string) {
  const url = new URL(href, 'https://example.test')
  return getHelpScreen(url.pathname, url.searchParams)
}

test('provides distinct actionable questions for every registered workspace destination', () => {
  const items = Object.values(NAVIGATION_AREAS).flatMap(area => area.items)
  for (const item of items) {
    const guide = resolve(buildNavItemHref(item))
    expect({ key: guide?.key, expectedKey: item.key }).toEqual({ key: item.key, expectedKey: item.key })
    const entries = guide?.faq.entries ?? []
    expect(entries.length).toBeGreaterThanOrEqual(2)
    expect(new Set(entries.map(([question]) => question)).size).toBe(entries.length)
    expect(entries.every(([task, instructions]) => task.trim() &&
      (typeof instructions === 'string' ? instructions.length > 35 : instructions.length >= 2 && instructions.every(step => step.trim())))).toBe(true)
  }
})

test.each([
  ['/robots', 'robots', false], ['/robots/session?mode=agent', 'robots', false],
  ['/robots?mode=imprenta&instance=new', 'contentCreator', true], ['/robots?mode=workflow', 'workflows', true],
  ['/dashboard', 'reportPerformance', true], ['/dashboard?tab=sales&section=channels', 'reportSales', true],
  ['/settings?segment=procurement', 'procurementSettings', true], ['/settings?tab=attendance', 'attendanceSettings', true],
  ['/catalog/modifier-groups', 'modifierGroups', true], ['/inventory/movements/transfer-id', 'inventoryTransfers', true],
  ['/canvas', 'canvases', true], ['/canvas/example?version=3', 'canvasEditor', false], ['/orders/order-id', 'orders', true],
  ['/attendance?view=shifts', 'attendanceOpenShifts', true], ['/attendance?view=corrections', 'attendanceCorrections', true],
  ['/attendance?view=settings', 'attendance', true], ['/applications', 'applicationsDatabase', true],
  ['/create-site', 'createSite', true], ['/onboarding', 'onboarding', true], ['/companies/company-id', 'companyProfile', true],
  ['/content/deepResearch', 'researchPreview', true], ['/agents/tools/log-id', 'toolLog', true],
  ['/agents/agent-id/command-id', 'commandDetail', true], ['/agents/agent-id?tab=connectors', 'agentTools', true],
  ['/settings/social_network', 'socialCallback', true], ['/connectors/callback', 'connectorCallback', true],
  ['/records/record-id', 'recordDetail', true], ['/shipments/shipment-id', 'shipmentDetail', true],
] as const)('resolves %s to %s', (href, key, assistantMode) => {
  expect(resolve(href)).toMatchObject({ key, assistantMode })
})

test('does not interpret unknown routes as specific workspace guides', () => {
  expect(resolve('/shop/test')).toBeNull()
  expect(resolve('/not-a-real-screen')).toBeNull()
  for (const path of ['/dashboard-archive', '/dashboard/nonexistent', '/settings/no-such-panel', '/robots/private-answer',
    '/robots/private-answer/id/download', '/records/id/unimplemented', '/inventory/movements/id/nonexistent']) {
    expect(resolve(path)).toBeNull()
  }
})