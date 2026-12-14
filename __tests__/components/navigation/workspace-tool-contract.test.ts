/** @jest-environment node */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getHelpNavKey, screenFaqCatalog } from '@/app/components/screen-assistant/screen-faqs'
import { getWorkspaceToolActions, workspaceReadSources } from '@/app/components/screen-assistant/workspace-tool-actions'
import { allowedWorkspaceTools, screenToolActions, visibleWorkspaceActions } from '@/app/components/screen-assistant/workspace-action-visibility'
import type { McpCatalogTool } from '@/app/components/workflows/types'

const site = { id: 'site', user_id: 'owner' }
const access = (blocked: string[] = [], admin = false, actor = 'member') => ({
  isReady: true, verifiedWorkspaceLists: { actorId: actor, siteId: site.id, blockedScreens: blocked, isAdmin: admin },
  canAccessNavKey: (key: string) => admin || !blocked.includes(key),
})
const screenTools = ['list_canvases', 'read_canvas', 'read_screen_context', 'read_canvas_media_references', 'write_on_canvas']
const entries = Object.keys(screenFaqCatalog).map(key => [key, getWorkspaceToolActions(key)] as const)

test('Content keeps useful native reads and hides only shortcuts with unavailable dependencies', () => {
  const actions = getWorkspaceToolActions('content')
  expect(actions.length).toBeGreaterThan(4)
  const visible = visibleWorkspaceActions(actions, [{ name: 'content' }, { name: 'copywriting' }])
  expect(visible.map(a => a.label)).toEqual(['Review a saved content draft', 'What is waiting for review?',
    'Adapt an article into an email', 'Turn a saved script into a shot list'])
  expect(actions.find(a => a.label === 'Check posts on a social account')?.tools).toEqual(['social_media_accounts', 'social_media_posts'])
})

test('every ordinary preset has reviewed tool dependencies, never a private screen tool or a filler', () => {
  const tools = new Set<string>()
  for (const [key, actions] of entries) {
    expect(new Set(actions.map(a => a.label)).size).toBe(actions.length)
    for (const a of actions) {
      expect(a.tools.length).toBeGreaterThan(0)
      for (const name of a.tools) {
        tools.add(name)
        expect({ key, name, registered: Object.hasOwn(workspaceReadSources, name) }).toMatchObject({ registered: true })
        expect(screenTools).not.toContain(name)
      }
    }
  }
  expect([...tools].sort()).toEqual(Object.keys(workspaceReadSources).sort())
  for (const key of [null, 'not-a-screen', 'constructor', '__proto__', 'contentCanvas']) expect(getWorkspaceToolActions(key)).toEqual([])
})

const catalog: McpCatalogTool[] = [
  { name: 'new_team_tool', label: 'Team directory', actions: ['list'], screenPolicy: { screens: ['team'] } },
  { name: 'shared', screenPolicy: { screens: ['team', 'calendar'] } },
  { name: 'manager', screenPolicy: { screens: ['team'], adminOnly: true } },
  { name: 'owner', screenPolicy: { screens: ['team'], siteOwnerOnly: true } },
  { name: 'content', screenPolicy: { screens: ['content'] } }, { name: 'workflow_only' },
]

test('discovers mapped tools without a per-page preset and requires every Team screen and role', () => {
  const pick = (actor: ReturnType<typeof access>) => screenToolActions(getHelpNavKey('team'), allowedWorkspaceTools(catalog, actor, site))
  expect(pick(access(['calendar'])).map(a => a.label)).toEqual(['Team directory'])
  expect(pick(access()).map(a => a.tools[0])).toEqual(['new_team_tool', 'shared'])
  expect(pick(access([], true)).map(a => a.tools[0])).toEqual(['new_team_tool', 'shared', 'manager'])
  expect(pick(access([], true, 'owner')).map(a => a.tools[0])).toEqual(['new_team_tool', 'shared', 'manager', 'owner'])
  expect(getHelpNavKey('catalogItemDetail')).toBe('catalog')
  expect(screenToolActions('teleprompter', allowedWorkspaceTools(catalog, access(), site)).map(a => a.label)).toEqual(['content'])
  expect(screenToolActions(undefined, catalog)).toEqual([])
})

test('missing policy, stale scope and denied Robots access cannot produce live suggestions', () => {
  for (const key of ['robots', 'aiWorkspace']) expect(allowedWorkspaceTools(catalog, access([key]), site)).toEqual([])
  expect(allowedWorkspaceTools(catalog, null, site)).toEqual([])
  expect(allowedWorkspaceTools(catalog, access(), { ...site, id: 'changed' })).toEqual([])
  expect(allowedWorkspaceTools([{ name: 'legacy' }], access([], true), site)).toEqual([])
  expect(visibleWorkspaceActions(getWorkspaceToolActions('leads'), [])).toEqual([])
})

test('relevance can place or remove an admitted tool, but never admits one', () => {
  const tools: McpCatalogTool[] = [
    { name: 'catalog_commerce', relevantScreens: ['modifierGroups'], screenPolicy: { screens: ['catalog'] } },
    { name: 'no_placement', relevantScreens: [], screenPolicy: { screens: ['modifierGroups'] } },
    { name: 'unavailable', relevantScreens: ['modifierGroups'] },
    { name: 'legacy', screenPolicy: { screens: ['modifierGroups'] } },
  ]
  const names = (blocked: string[]) => screenToolActions(getHelpNavKey('modifierGroupDetail'),
    allowedWorkspaceTools(tools, access(blocked), site)).map(a => a.tools[0])
  expect(names([])).toEqual(['catalog_commerce', 'legacy'])
  expect(names(['catalog'])).toEqual(['legacy'])
  expect(screenToolActions('catalog', allowedWorkspaceTools(tools, access(), site))).toEqual([])
})

// The default web CI does not require the API repository. Pass its path for a cross-check
// against the actual router in the release checkout, not another copy of its tool list.
const api = process.env.SCREEN_HELP_API_ROOT
const checkApi = api ? test : test.skip
checkApi('tool definitions and screen access projections match the supplied API checkout', () => {
  const upstream = JSON.parse(readFileSync(resolve(api!, 'src/app/api/agents/tools/router/tool-screen-map.json'), 'utf8')).tools
  for (const [name, source] of Object.entries(workspaceReadSources)) {
    expect(existsSync(resolve(api!, source.definition))).toBe(true)
    expect(upstream[name]?.screens?.length).toBeGreaterThan(0)
  }
})
