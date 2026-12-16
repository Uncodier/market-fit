// Test-bundle aliases for the selected site, router and credential-free RPC client.
// Workspace access, Canvas feature projection, components and transport stay real.
import { PostgrestClient } from '@supabase/postgrest-js'
import ids from './identity.json'
const site = { currentSite: { id: ids.site }, requestScope: { actorId: ids.actor, siteId: ids.site } }
export const useOptionalSite = () => {
  const id = location.pathname.slice('/canvas/'.length)
  return location.pathname.startsWith('/canvas/') && Object.hasOwn(ids.demos,id) ? {currentSite:{id:ids.demos[id]}} : site
}
const router = { push(path) { if (path !== `/canvas/${ids.id}` && path !== '/canvas') throw Error('Unexpected navigation'); location.assign(path) } }
export const useRouter = () => router
export const usePathname = () => location.pathname
export const useSearchParams = () => new URLSearchParams(location.search)
const rpc = new PostgrestClient(`${location.origin}/rest/v1`)
const client = { rpc: rpc.rpc.bind(rpc), auth: { getUser: async () => ({data: {user: {id: ids.actor}}, error: null}),
  getSession: async () => ({data: {session: {user: {id: ids.actor}, access_token: 'offline-only'}}, error: null}) } }
export const createClient = () => client
