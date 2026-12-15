import 'server-only'
import { z } from 'zod'
import { readLimitedRequestBody, RequestBodyTooLargeError } from '@/lib/http/read-limited-request-body'
import { CANVAS_SOURCE_BYTES, commandSchema, createInputSchema, timestampSchema, uuidSchema } from '../contracts'
import { fail, requireVersion, requireUuid } from './server'

// Extra room for JSON escaping, patch text and framing; impose the separate source budget on decoded text.
export const MAX_CANVAS_REQUEST_BYTES = 2 * 1024 * 1024

export function queryParams(request: Request, allowed: string[]): URLSearchParams {
  const params = new URL(request.url).searchParams
  const seen = new Set<string>()
  for (const key of params.keys()) {
    if (seen.has(key) || !allowed.includes(key)) fail('invalid_input')
    seen.add(key)
  }
  return params
}

export function pageLimit(value: string | null) {
  const limit = value === null ? 20 : requireVersion(value)
  return limit <= 100 ? limit : fail('invalid_input')
}

export const dbCursor = z.object({ updated_at: timestampSchema, id: uuidSchema }).strict()
export function decodeCursor(raw: string | null) {
  if (raw === null) return null
  if (raw.length > 384 || !/^[a-zA-Z\d_-]+$/.test(raw)) fail('invalid_input')
  try { return dbCursor.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))) } catch { return fail('invalid_input') }
}
export function encodeCursor(cursor: z.infer<typeof dbCursor> | null) {
  return cursor && Buffer.from(JSON.stringify(cursor)).toString('base64url')
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') fail('unsupported_media_type')
  let value: unknown
  try {
    const bytes = await readLimitedRequestBody(request, MAX_CANVAS_REQUEST_BYTES)
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch (error) { return fail(error instanceof RequestBodyTooLargeError ? 'payload_too_large' : 'invalid_input') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('invalid_input')
  return value as Record<string, unknown>
}

function checkText(text: unknown) {
  if (typeof text !== 'string') return
  if (Buffer.byteLength(text, 'utf8') > CANVAS_SOURCE_BYTES) fail('payload_too_large')
  // Postgres text cannot represent NUL or unpaired UTF-16 surrogates. Never repair source bytes silently.
  if (text.includes('\0') || /[\uD800-\uDFFF]/u.test(text)) fail('invalid_input')
}
export async function readCommand(request: Request, canvasId?: string) {
  queryParams(request, [])
  const operationId = requireUuid(request.headers.get('idempotency-key'))
  const body = await readJson(request)
  checkText(body.html)
  checkText(body.title)
  checkText(body.summary)
  if (canvasId === undefined) {
    if ('action' in body && body.action !== 'create') fail('invalid_input')
    delete body.action
    const parsed = createInputSchema.safeParse(body)
    if (!parsed.success) fail('invalid_input')
    return { operationId, command: { action: 'create' as const, ...parsed.data } }
  }
  if ('canvas_id' in body && requireUuid(body.canvas_id) !== canvasId) fail('invalid_input')
  delete body.canvas_id
  if (body.action === 'patch' && Array.isArray(body.changes)) {
    if (body.changes.length > 100) fail('invalid_input')
    for (const change of body.changes) { checkText(change?.old_text); checkText(change?.new_text) }
  }
  const parsed = commandSchema.safeParse(body)
  if (!parsed.success) fail('invalid_input')
  return { operationId, command: { ...parsed.data, canvas_id: canvasId } }
}