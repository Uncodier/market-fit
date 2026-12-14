import { commandSchema, createInputSchema, type CanvasCommand, type CanvasReceipt } from '@/lib/canvas/contracts'
import { createCanvasStarter } from '@/lib/canvas/starter'
import type { CanvasTransport } from '@/lib/canvas/transport'
import { CanvasApiError, validId, validVersion } from '@/lib/canvas/transport/http'
import { isKnownDemoSite } from '@/lib/demo-data/registry'
import { v4 } from 'uuid'
import { appendRevision, checkSource, hash, readWorkspace, revisionAt, unpackOperation, writeWorkspace,
  type DemoDocument, type DemoWorkspace } from './documents'
import type { DemoCanvas } from './fixtures'

const permissions = { create: true, edit: true, delete: true }
const newId = () => v4() as ReturnType<Crypto['randomUUID']>

export function listDemoCanvasItems(siteId: string): DemoCanvas[] {
  if (!isKnownDemoSite(siteId)) return []
  return readWorkspace(siteId).documents.map(doc => doc.item)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id))
}

function findDocument(state: DemoWorkspace, canvasId: string) {
  const id = validId(canvasId), doc = state.documents.find(d => d.item.id === id)
  if (!doc) throw new CanvasApiError('not_found')
  return doc
}

function receipt(doc: DemoDocument, changed: boolean): CanvasReceipt {
  const { id, head_version: version } = doc.item
  return { saved: true, changed, canvas_id: id, version, editor_path: `/canvas/${id}?version=${version}` }
}

function createDocument(state: DemoWorkspace, title: string, html: string, kind: string, summary?: string, source?: DemoCanvas) {
  const time = new Date().toISOString()
  const doc: DemoDocument = { revisions: [], item: { id: newId(), title, head_version: 0,
    width: null, height: null, duration_ms: null, updated_at: time, archived_at: null,
    palette: source?.palette ?? 0, series: source?.series ?? 'Studio projects' } }
  appendRevision(doc, title, html, kind, time, summary)
  state.documents.push(doc)
  return receipt(doc, true)
}

function applyCommand(state: DemoWorkspace, id: string, cmd: CanvasCommand) {
  const doc = findDocument(state, id), item = doc.item
  if ('expected_version' in cmd && cmd.expected_version !== item.head_version) {
    throw new CanvasApiError('version_conflict', undefined, item.head_version)
  }
  if (item.archived_at && !['archive', 'unarchive', 'clone_version'].includes(cmd.action)) throw new CanvasApiError('archived')
  const base = revisionAt(doc, 'version' in cmd ? cmd.version : item.head_version)
  if (cmd.action === 'clone_version') return createDocument(state, cmd.title, base.html, cmd.action, cmd.summary, item)
  const time = new Date().toISOString()
  let { html } = base, title = base.history.title, archived = item.archived_at
  switch (cmd.action) {
    case 'rename': title = cmd.title; break
    case 'replace': html = cmd.html; break
    case 'archive': archived ??= time; break
    case 'unarchive': archived = null; break
    case 'patch':
      for (const { old_text, new_text } of cmd.changes) {
        const start = html.indexOf(old_text)
        if (start < 0 || html.indexOf(old_text, start + 1) !== -1) throw new CanvasApiError('patch_conflict')
        html = html.slice(0, start) + new_text + html.slice(start + old_text.length)
        checkSource(html)
      }
      break
  }
  const changed = cmd.action === 'restore_version' || html !== base.html || title !== item.title || archived !== item.archived_at
  if (changed) {
    appendRevision(doc, title, html, cmd.action, time, cmd.summary)
    item.archived_at = archived
  }
  return receipt(doc, changed)
}

function pageSize(limit = 20) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new CanvasApiError('invalid_input')
  return limit
}

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('The read was aborted.', 'AbortError')
}

/** No live transport or server fallback. A mutation and its receipt share one synchronous sessionStorage write. */
export function getDemoCanvasTransport(siteId: string): CanvasTransport {
  if (!isKnownDemoSite(siteId)) throw new CanvasApiError('forbidden')
  const state = () => readWorkspace(siteId)
  function mutate(key: string, body: unknown, apply: (s: DemoWorkspace) => CanvasReceipt) {
    const id = validId(key), s = state(), fingerprint = hash(JSON.stringify(body)), previous = s.operations[id]
    if (previous) {
      if (previous.hash !== fingerprint) throw new CanvasApiError('operation_mismatch')
      return unpackOperation(previous)
    }
    try { s.operations[id] = { hash: fingerprint, receipt: apply(s) } }
    catch (error) {
      if (!(error instanceof CanvasApiError)) throw error
      s.operations[id] = { hash: fingerprint, error: error.code, current_version: error.current_version }
    }
    writeWorkspace(siteId, s)
    return unpackOperation(s.operations[id])
  }
  const commandCanvas: CanvasTransport['commandCanvas'] = async (canvasId, command, key) => {
    const id = validId(canvasId), parsed = commandSchema.safeParse(command)
    if (!parsed.success) throw new CanvasApiError('invalid_input')
    return mutate(key, [id, parsed.data], s => applyCommand(s, id, parsed.data))
  }
  return {
    newCanvasOperationId: newId,
    async createCanvas(input, key) {
      const parsed = createInputSchema.safeParse(input)
      if (!parsed.success) throw new CanvasApiError('invalid_input')
      const data = parsed.data
      return mutate(key, ['create', data], s => createDocument(s, data.title,
        'html' in data ? data.html : createCanvasStarter(data), 'create', data.summary))
    },
    commandCanvas,
    cloneCanvas: (id, version, title, key) => commandCanvas(id, { action: 'clone_version', version, title }, key),
    async getCanvasOperation(key, signal) {
      checkAbort(signal)
      const op = state().operations[validId(key)]
      return op ? unpackOperation(op) : null
    },
    async getCanvas(id, version, signal) {
      checkAbort(signal)
      const doc = findDocument(state(), id), item = doc.item, rev = revisionAt(doc, validVersion(version ?? item.head_version))
      const { html, width, height, duration_ms, runtime_version, history: { bytes, sha256, title } } = rev
      return { id: item.id, title, html, width, height, duration_ms, runtime_version, bytes, sha256,
        version: rev.history.version, head_version: item.head_version, archived_at: item.archived_at,
        permissions: { ...permissions, edit: version === undefined && !item.archived_at, restore: !item.archived_at } }
    },
    async listCanvasVersions(id, input = {}, signal) {
      checkAbort(signal)
      const limit = pageSize(input.limit), before = input.cursor === undefined ? Infinity : validVersion(Number(input.cursor))
      const rows = findDocument(state(), id).revisions.filter(r => r.history.version < before).reverse()
      const items = rows.slice(0, limit).map(r => r.history)
      return { items, next_cursor: rows.length > limit ? String(items[limit - 1].version) : null }
    },
    async listCanvases(input = {}, signal) {
      checkAbort(signal)
      const limit = pageSize(input.limit), query = (input.query ?? '').trim().toLowerCase()
      const rows = listDemoCanvasItems(siteId).filter(c => !!c.archived_at === (input.status === 'archived') && c.title.toLowerCase().includes(query))
      const start = input.cursor === undefined ? 0 : rows.findIndex(c => c.id === validId(input.cursor)) + 1
      if (input.cursor !== undefined && !start) throw new CanvasApiError('invalid_input')
      const items = rows.slice(start, start + limit)
      return { items, next_cursor: rows.length > start + limit ? items[limit - 1].id : null, permissions: { ...permissions } }
    },
  }
}