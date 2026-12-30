import { validate as isUuid, v4 as uuidv4 } from 'uuid'
import { createClient } from '@/lib/supabase/client'

function pendingRow(id: string, siteId: string, actorId: string) {
  return { id, site_id: siteId, user_id: actorId, created_by: actorId,
    name: 'Assistant Session', status: 'pending', instance_type: 'ubuntu' }
}

/** Explicit caller-scoped creation. The instance, owner and access rules are enforced by RLS. */
export async function createPendingInstance(siteId: string, canInsert: () => boolean, expectedActorId?: string) {
  if (!canInsert()) return null
  try {
    const db = createClient()
    const { data: { user }, error: authError } = await db.auth.getUser()
    if (authError || !user || (expectedActorId && user.id !== expectedActorId) || !canInsert()) return null
    const { data, error } = await db.from('remote_instances').insert([pendingRow(uuidv4(), siteId, user.id)]).select().single()
    return !error && data?.id ? data : null
  } catch {
    return null
  }
}

type HelpOrigin = { screen: string; resource?: string }

/** The frame supplies a resolved catalog key. Only the editor's UUID may leave
 * browser storage as a resource ID. Attribution never grants resource access. */
function helpMetadata({ screen, resource }: HelpOrigin) {
  const base = { origin: 'embedded', embedded: true, host_screen: screen }
  if (screen === 'canvasEditor' && resource !== undefined) {
    if (!isUuid(resource)) return null
    return { ...base, resource_type: 'canvas', resource_id: resource }
  }
  if (screen === 'canvases' && resource === 'collection') return { ...base, resource_type: 'canvas_collection' }
  return base
}

/** The locator is only an address. Recover it with a fresh owner/site-scoped RLS read,
 * never an upsert: absence can mean denial, deletion, or an insert still in flight. */
export async function prepareHelpInstance(siteId: string, actorId: string, isCurrent: () => boolean,
  locate: () => { id: string; insert: boolean } | null, origin: HelpOrigin,
  onInsertDenied: (id: string) => void, onMissing?: () => void) {
  const controller = new AbortController()
  const live = () => !controller.signal.aborted && isCurrent()
  async function prepare() {
    if (!live()) return null
    const metadata = helpMetadata(origin)
    if (!metadata) return null
    const db = createClient()
    if (db._isMock || db._isDemo) return null
    const { data: { user }, error: authError } = await db.auth.getUser()
    if (!live() || authError || !user || user.is_anonymous || user.id !== actorId) return null
    // Synchronously claim only after auth, immediately before the one possible insert.
    const address = locate()
    if (!address) return null
    const { id, insert } = address
    const fields = 'id,site_id,user_id,created_by,is_archived,status'
    const table = db.from('remote_instances')
    const query = insert ? table.insert([{ ...pendingRow(id, siteId, user.id), metadata }]).select(fields) :
      table.select(fields).eq('id', id).eq('site_id', siteId).eq('user_id', user.id)
        .eq('created_by', user.id).eq('is_archived', false)
    const { data, error, status } = await query.abortSignal(controller.signal).retry(false).single()
    if (live() && !insert && status === 406 && error?.code === 'PGRST116') onMissing?.()
    // A confirmed rejection did not insert a row. A timeout, network failure, conflict or
    // malformed response is ambiguous and must retain the locator for read-only recovery.
    if (live() && insert && error && (status === 401 || status === 403 || error.code === 'PERMISSION_UNVERIFIED')) {
      onInsertDenied(id)
    }
    return live() && !error && data?.id === id && data.site_id === siteId && data.user_id === user.id &&
      data.created_by === user.id && data.is_archived === false && (!insert || data.status === 'pending') ? id : null
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    // getUser itself may not be abortable. An expired attempt must not later start an insert.
    return await Promise.race([prepare(), new Promise<null>(resolve => {
      timer = setTimeout(() => { controller.abort(); resolve(null) }, 15_000)
    })])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}