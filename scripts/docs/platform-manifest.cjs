// Only reviewed launcher metadata, never routes, workspace records or credentials.
const path = require('node:path')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '../..')

function platformManifest() {
  const { LAUNCHER_APPS, LAUNCHER_GROUPS } = require('../../app/config/launcher-groups')
  const { buildNavItemHref, getNavItemTitle } = require('../../app/config/navigation-areas')
  const { getHelpScreen, getHelpNavKey } = require('../../app/components/screen-assistant/screen-faqs')
  const { appsLauncherMessages } = require('../../app/context/locales/screens/apps-launcher')
  const english = appsLauncherMessages('en')
  const spanish = { ...appsLauncherMessages('es'), ...require('../../app/context/locales/workspace/es/layout.json'),
    ...require('../../app/context/locales/procurement/common-es.json'), ...require('../../app/context/locales/procurement/policy-es.json') }
  const apps = LAUNCHER_APPS.map(({ area, item }) => {
    const { pathname, searchParams } = new URL(buildNavItemHref(item), 'https://launcher.invalid')
    const guide = getHelpScreen(pathname, searchParams)
    const keys = [item.key, item.parentScreenKey, getHelpNavKey(guide?.key)]
    const groups = [...LAUNCHER_GROUPS.stack, ...LAUNCHER_GROUPS.goal].filter(group => group.appKeys.includes(item.key))
    const label = getNavItemTitle(item, key => spanish[key] ?? key)
    return {
      area, key: item.key, screens: [...new Set(keys.filter(Boolean))], title: guide?.faq.title ?? item.key,
      groups: groups.map(group => english[group.titleKey] ?? group.titleKey),
      aliases: [label, ...groups.map(group => spanish[group.titleKey])].filter(Boolean),
      faq: (guide?.faq.entries ?? []).map(([question, answer]) => ({ question,
        answer: Array.isArray(answer) ? answer.join(' ') : answer })),
    }
  })
  assert.ok(apps.length && new Set(apps.map(app => app.key)).size === apps.length, 'Invalid launcher keys')
  return { version: 1, apps }
}

module.exports = { platformManifest }
if (require.main === module) {
  require('ts-node').register({ project: path.join(root, 'tsconfig.json'), transpileOnly: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', jsx: 'react-jsx' } })
  require('tsconfig-paths').register({ baseUrl: root, paths: { '@/*': ['./*'] } })
  const { apps } = platformManifest()
  const output = `{"version":1,"apps":[\n${apps.map(app => JSON.stringify(app)).join(',\n')}\n]}\n`
  const [target, mode] = process.argv.slice(2)
  if (!target) process.stdout.write(output)
  else if (mode === '--check') {
    if (fs.readFileSync(target, 'utf8') !== output) throw Error('Platform manifest is stale. Regenerate it from the launcher.')
  } else {
    assert.equal(mode, undefined)
    assert.equal(path.basename(target), 'platform-manifest.json')
    fs.writeFileSync(target, output)
  }
}