import type { z } from 'zod'
import { fetchRead } from '@/lib/http/fetch-read'
import { errors, isCanvasErrorCode, type CanvasErrorCode } from '../contracts/errors'
import { receiptSchema, uuidSchema, versionSchema } from '../contracts'

export class CanvasApiError extends Error {
  constructor(readonly code: CanvasErrorCode, readonly status = Number(errors[code][0]), readonly current_version?: number) {
    super(errors[code][1])
    this.name = 'CanvasApiError'
  }
}
export class CanvasUnknownOutcomeError extends CanvasApiError {
  constructor(readonly operationId: string) {
    super('unknown_outcome')
    this.name = 'CanvasUnknownOutcomeError'
  }
}
export type CanvasTransportScope = { siteId: string; actorId: string }
export function validId(value: unknown): string {
  const parsed = uuidSchema.safeParse(value)
  if (!parsed.success) throw new CanvasApiError('invalid_input')
  return parsed.data.toLowerCase()
}
export function validVersion(value: unknown) {
  const parsed = versionSchema.safeParse(value)
  if (!parsed.success) throw new CanvasApiError('invalid_input')
  return parsed.data
}

function errorResponse(status: number, data: unknown): CanvasApiError | undefined {
  const detail = (data as { error?: { code?: unknown; current_version?: unknown } } | null)?.error
  if (!isCanvasErrorCode(detail?.code) || errors[detail.code][0] !== status) return undefined
  const current = versionSchema.safeParse(detail.current_version)
  return new CanvasApiError(detail.code, status, detail.code === 'version_conflict' && current.success ? current.data : undefined)
}

/** `null` is an explicitly unresolved scope (hook during an identity transition), not permission to omit it. */
function scopeHeaders(scope?: CanvasTransportScope | null): Record<string, string> {
  if (scope === null) throw new CanvasApiError('forbidden')
  return scope ? { 'X-Canvas-Expected-Site': validId(scope.siteId), 'X-Canvas-Expected-Actor': validId(scope.actorId) } : {}
}
const options = { credentials: 'same-origin', cache: 'no-store', redirect: 'error' } as const
export function createHttp(scope?: CanvasTransportScope | null) {
  return {
    async read<T>(path: string, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
      const headers = { ...scopeHeaders(scope), Accept: 'application/json' }
      try {
        const response = await fetchRead(path, { ...options, headers, signal })
        const data: unknown = await response.json()
        if (!response.ok) throw errorResponse(response.status, data) ?? new CanvasApiError('unavailable')
        const parsed = schema.safeParse(data)
        if (!parsed.success) throw new CanvasApiError('unavailable')
        return parsed.data
      } catch (error) {
        if (error instanceof CanvasApiError || signal?.aborted) throw error
        throw new CanvasApiError('unavailable')
      }
    },
    async mutate(path: string, command: unknown, key: string) {
      const operationId = validId(key)
      const headers = { ...scopeHeaders(scope), Accept: 'application/json', 'Content-Type': 'application/json', 'Idempotency-Key': operationId }
      const body = JSON.stringify(command)
      try {
        // Never send this POST twice. A timeout includes the case where the DB committed.
        const response = await fetch(path, { ...options, method: 'POST', headers, body, signal: AbortSignal.timeout(30_000) })
        const data: unknown = await response.json()
        if (!response.ok) {
          const denial = errorResponse(response.status, data)
          if (denial && response.status < 500) throw denial
          throw new CanvasUnknownOutcomeError(operationId)
        }
        const parsed = receiptSchema.safeParse(data)
        if (!parsed.success) throw new CanvasUnknownOutcomeError(operationId)
        return parsed.data
      } catch (error) {
        if (error instanceof CanvasApiError) throw error
        throw new CanvasUnknownOutcomeError(operationId)
      }
    },
  }
}