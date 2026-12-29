// Invoked in the API checkout with its installed tsx loader and an isolated environment.
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { syncBuiltinESMExports } from 'node:module'
import { pathToFileURL } from 'node:url'

const offline = () => { throw new Error('The screen coverage audit cannot contact a service') }
globalThis.fetch = offline
net.Socket.prototype.connect = offline
// Some SDKs load dotenv as an import side effect. Never let them read a local secret file.
const readFileSync = fs.readFileSync
fs.readFileSync = function (file, ...args) {
  if (/(^|\/)\.env(?:\.|$)/.test(String(file))) throw Error('Environment files are not audit inputs')
  return readFileSync.call(this, file, ...args)
}
syncBuiltinESMExports()
const source = name => import(pathToFileURL(path.resolve('src', name)).href)
const { getAssistantToolDefinitions } = await source('app/api/robots/instance/assistant/assistant-tools.ts')
const { listMcpCatalog } = await source('lib/services/workflow-robot/mcp-catalog.ts')
const definitions = getAssistantToolDefinitions('workflow-catalog', undefined, 'workflow-catalog')
if (process.argv[2] === '--preview') {
  const { routeTools } = await source('app/api/agents/tools/router/assistantProtocol.ts')
  const access = { isAdmin: false, blockedScreens: [] }
  const tools = routeTools(definitions, { siteId: 'offline', userId: 'offline' },
    { access, intent: process.argv.slice(3).join(' '), skills: true })
  const description = tools.find(tool => tool.name === 'tools')?.description ?? ''
  const start = description.indexOf('# MAKINARI.md')
  if (start < 0) throw Error('Platform discovery is not available in this API checkout')
  fs.writeFileSync(3, description.slice(start) + '\n')
} else {
  // Send only the projection, never a closure or session context. Isolate it from SDK stdout.
  fs.writeFileSync(3, JSON.stringify({ definitions: definitions.length, catalog: listMcpCatalog(definitions) }))
}