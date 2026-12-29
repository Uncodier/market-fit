// Offline audit. Run from any directory; --json adds the full route/role/tool matrix.
const assert = require('node:assert/strict')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const webRoot = path.resolve(__dirname, '../..')
const preview = process.argv[2] === '--preview'
const child = spawnSync(process.execPath, ['--import=tsx', path.join(__dirname, 'screen-coverage-catalog.mjs'),
  ...(preview ? process.argv.slice(2) : [])], {
  cwd: path.resolve(webRoot, '../API'), encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'ignore', 'pipe', 'pipe'],
  env: { TSX_DISABLE_CACHE: '1', NEXT_PUBLIC_SUPABASE_URL: 'https://db.example.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'offline-fixture', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'offline-fixture', OPENAI_API_KEY: 'offline-fixture' },
})
if (child.error || child.status !== 0) throw child.error || Error(`Offline API factory failed: ${child.stderr}`)
if (preview) {
  console.log('Offline preview only: simulated unblocked member, base definitions, no account or resource bindings.')
  console.log(child.output[3])
  return
}
const { definitions, catalog } = JSON.parse(child.output[3])
require('ts-node').register({ project: path.join(webRoot, 'tsconfig.json'), transpileOnly: true,
  compilerOptions: { module: 'commonjs', moduleResolution: 'node', jsx: 'react-jsx' } })
require('tsconfig-paths').register({ baseUrl: webRoot, paths: { '@/*': ['./*'] } })
const web = name => require(path.join(webRoot, name))
const { LAUNCHER_APPS } = web('app/config/launcher-groups')
const { buildNavItemHref } = web('app/config/navigation-areas')
const { shouldUseLayout } = web('app/config/routes')
const { getKnownNavKeys } = web('lib/auth/screen-access')
const help = name => web('app/components/screen-assistant/' + name)
const { getHelpScreen, getHelpNavKey } = help('screen-faqs')
const { allowedWorkspaceTools, screenToolActions, visibleWorkspaceActions } = help('workspace-action-visibility')
const { getWorkspaceToolActions } = help('workspace-tool-actions')
const reviewed = catalog.filter(tool => tool.screenPolicy)
const valid = new Set([...getKnownNavKeys(), 'robots', 'aiWorkspace'])
assert.equal(new Set(catalog.map(tool => tool.name)).size, catalog.length, 'Duplicate catalog definition')
assert.ok(reviewed.length && reviewed.every(tool => Array.isArray(tool.relevantScreens) &&
  [...tool.relevantScreens, ...tool.screenPolicy.screens].every(key => valid.has(key))), 'Missing or invalid screen metadata')
const roles = ['owner', 'admin', 'member']
const profiles = Object.fromEntries(roles.map(role => {
  const allowed = allowedWorkspaceTools(catalog, { isReady: true, canAccessNavKey: () => true,
    verifiedWorkspaceLists: { isAdmin: role !== 'member', actorId: role, siteId: 'site' } }, { id: 'site', user_id: 'owner' })
  const before = allowed.map(tool => {
    const legacy = { ...tool }
    delete legacy.relevantScreens
    return legacy
  })
  return [role, { after: allowed, before }]
}))
const rows = LAUNCHER_APPS.map(({ area, item }) => {
  const href = buildNavItemHref(item)
  const { pathname, searchParams } = new URL(href, 'https://launcher.invalid')
  const guide = getHelpScreen(pathname, searchParams)
  const navKey = getHelpNavKey(guide?.key)
  const host = !shouldUseLayout(pathname) ? 'no workspace layout' : guide?.assistantMode === false ? 'FAQ only' :
    pathname === '/canvas' ? 'bound Canvas library' : !navKey ? 'no mapped Help key' : 'ordinary'
  const stats = Object.fromEntries(roles.map(role => {
    const { before, after } = profiles[role]
    const names = tools => host === 'ordinary' ? screenToolActions(navKey, tools, guide.faq.title).flatMap(action => action.tools) : []
    const presets = host === 'ordinary' ? visibleWorkspaceActions(getWorkspaceToolActions(guide.key), after).map(action => action.label) : []
    return [role, { before: names(before), after: names(after), presets }]
  }))
  return { area, key: item.key, href, guide: guide?.key ?? null, navKey: navKey ?? null, host, stats }
})
for (const field of ['key', 'href']) assert.equal(new Set(rows.map(row => row[field])).size, rows.length, `Duplicate launcher ${field}`)
const summary = roles.flatMap(role => ['before', 'after'].map(mode => {
  const counts = rows.map(row => row.stats[role][mode].length)
  const any = counts.filter(Boolean).length
  return { role, mode, allowedTools: profiles[role][mode].length, destinations: rows.length, covered: any,
    uncovered: rows.length - any, placements: counts.reduce((a, b) => a + b, 0),
    coveredWithPresets: rows.filter((row, i) => counts[i] || row.stats[role].presets.length).length }
}))
const output = { definitions, catalog: catalog.length, reviewed: reviewed.length,
  empty: reviewed.filter(tool => !tool.relevantScreens.length).map(tool => tool.name), summary, rows }
if (process.argv.includes('--json')) console.log(JSON.stringify(output, null, 2))
else {
  console.log(`${output.definitions} definitions; ${output.catalog} catalog tools; ${output.reviewed} ordinary policies; empty relevance: ${output.empty.join(', ') || 'none'}`)
  console.table(summary)
  for (const role of roles) console.log(`${role} without a mapped tool: ${rows.filter(row => !row.stats[role].after.length).map(row => row.key).join(', ')}`)
}