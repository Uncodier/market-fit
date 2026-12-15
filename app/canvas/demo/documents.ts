import sha256 from 'crypto-js/sha256'
import { CANVAS_SOURCE_BYTES, type CanvasReceipt, type CanvasVersion } from '@/lib/canvas/contracts'
import type { CanvasErrorCode } from '@/lib/canvas/contracts/errors'
import { sourceBytes } from '@/lib/canvas/model-types'
import { parseCanvasDocument } from '@/lib/canvas/source-index'
import { CanvasApiError } from '@/lib/canvas/transport/http'
import { demoCanvases, sampleCanvasHtml, type DemoCanvas } from './fixtures'

type Revision = { history: CanvasVersion; html: string; runtime_version: string | null } &
  Pick<DemoCanvas, 'width' | 'height' | 'duration_ms' | 'captions'>
export type DemoDocument = { item: DemoCanvas; revisions: Revision[] }
type Operation = { hash: string } & ({ receipt: CanvasReceipt } | { error: CanvasErrorCode; current_version?: number })
export type DemoWorkspace = { documents: DemoDocument[]; operations: Record<string, Operation> }

export const hash = (value: string) => sha256(value).toString()
export function checkSource(html: string) {
  if (sourceBytes(html) > CANVAS_SOURCE_BYTES) throw new CanvasApiError('payload_too_large')
  if (/\0|[\uD800-\uDFFF]/u.test(html)) throw new CanvasApiError('invalid_input')
}

export function appendRevision(doc: DemoDocument, title: string, html: string, kind: string, time: string, summary?: string) {
  checkSource(html)
  const model = parseCanvasDocument(html)
  const geometry = {
    width: model.managed ? model.width : null, height: model.managed ? model.height : null,
    duration_ms: model.managed ? model.durationMs : null,
  }
  const text = model.layers.find(l => l.id === 'headline')?.text
  const captions = text ? [text] : undefined
  const version = doc.revisions.length + 1
  doc.revisions.push({ html, ...geometry, captions, runtime_version: model.managed ? '1' : null,
    history: { title, version, change_kind: kind, created_at: time, producer: 'editor', author_user_id: null,
      summary: summary ?? null, bytes: sourceBytes(html), sha256: hash(html) } })
  Object.assign(doc.item, geometry, { title, captions, updated_at: time, head_version: version })
}

export function revisionAt(doc: DemoDocument, version: number) {
  const revision = doc.revisions[version - 1]
  if (!revision) throw new CanvasApiError('not_found')
  return revision
}

function seedWorkspace(siteId: string): DemoWorkspace {
  return { operations: {}, documents: demoCanvases(siteId).map(item => {
    const doc: DemoDocument = { item: { ...item }, revisions: [] }
    for (let v = 1; v <= item.head_version; v++) {
      const time = new Date(Date.parse(item.updated_at) - (item.head_version - v) * 3600000).toISOString()
      appendRevision(doc, item.title, sampleCanvasHtml(item, v), v === 1 ? 'create' : 'replace', time)
    }
    return doc
  }) }
}

// Only immutable public seed data is cached, never a user's session documents.
const seeds = new Map<string, string>()
const storageKey = (siteId: string) => `canvas:demo:v1:${siteId}`
export function readWorkspace(siteId: string): DemoWorkspace {
  let raw: string | null = null
  try { raw = window.sessionStorage.getItem(storageKey(siteId)) } catch { /* Read-only fixtures outside a browser or with storage blocked. */ }
  if (raw === null) {
    if (!seeds.has(siteId)) seeds.set(siteId, JSON.stringify(seedWorkspace(siteId)))
    raw = seeds.get(siteId)!
  }
  try {
    const state = JSON.parse(raw) as DemoWorkspace
    if (!Array.isArray(state.documents) || !state.operations || typeof state.operations !== 'object') throw Error()
    return state
  } catch { throw new CanvasApiError('unavailable') }
}

export function writeWorkspace(siteId: string, state: DemoWorkspace) {
  try { window.sessionStorage.setItem(storageKey(siteId), JSON.stringify(state)) }
  catch (error) { throw new CanvasApiError(error instanceof Error && error.name === 'QuotaExceededError' ? 'quota_exceeded' : 'unavailable') }
}

export function unpackOperation(operation: Operation) {
  if ('error' in operation) throw new CanvasApiError(operation.error, undefined, operation.current_version)
  return operation.receipt
}