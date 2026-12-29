import type { ApiResponse } from './api-client-response'
import { withTimeout } from './request-timeout'
import { canvasAssistantError } from '@/lib/canvas/assistant-error'

export type OnStreamAccepted = (address?: { instanceId: string; userLogId: string }) => void

const STREAM_TIMEOUT_MS = 13 * 60 * 1000
// The assistant sends a keepalive every 15s. Allow several missed heartbeats.
const STREAM_IDLE_MS = 45_000
const MAX_EVENT_CHARACTERS = 1024 * 1024

function streamFailure(message: string, code: string): ApiResponse<never> {
  // Once a stream is open the workflow may already have side effects. Never replay it.
  return { success: false, status: 200, retryable: false, error: { message, code } }
}

function readEvent<T>(frame: string, onAccepted: OnStreamAccepted): ApiResponse<T> | null {
  let event = ''
  const data: string[] = []
  for (const line of frame.split(/\r?\n/)) {
    if (line.startsWith('event:')) event = line.slice(6).trim()
    if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
  }
  if (!data.length) return null // Keepalive comments are not completion.

  const payload = JSON.parse(data.join('\n'))
  const canvas = canvasAssistantError(payload.error, payload.resource_outcome != null || payload.resource_private === true)
  if (event === 'paused' || event === 'continuing' || event === 'unconfirmed') {
    if (payload.type !== event || payload.execution_status !== event || payload.success !== false) {
      return streamFailure('The assistant status could not be confirmed.', 'ASSISTANT_STREAM_INCOMPLETE')
    }
    if (event === 'unconfirmed') return { ...streamFailure('The status of the original turn could not be confirmed.',
      'ASSISTANT_STATUS_UNAVAILABLE'), execution_status: event,
      ...(typeof payload.user_log_id === 'string' && { user_log_id: payload.user_log_id }) }
    const continuing = event === 'continuing'
    if (canvas && !continuing) return { ...streamFailure(canvas.message, canvas.code), execution_status: event }
    const fallback = continuing ? 'The assistant is still working.' : 'This turn paused before completion.'
    const code = continuing ? 'ASSISTANT_WORKFLOW_CONTINUING' : 'ASSISTANT_WORKFLOW_PAUSED'
    return { ...streamFailure(typeof payload.error?.message === 'string' && payload.error.message ? payload.error.message : fallback,
      typeof payload.error?.code === 'string' ? payload.error.code : code), execution_status: event }
  }
  if (event === 'error' || payload.type === 'error' || payload.success === false) {
    if (canvas) return streamFailure(canvas.message, canvas.code)
    return streamFailure(
      typeof payload.error?.message === 'string'
        ? payload.error.message
        : 'The assistant could not complete this request. Please try again.',
      typeof payload.error?.code === 'string' ? payload.error.code : 'ASSISTANT_WORKFLOW_FAILED',
    )
  }
  if (event === 'accepted' && payload.type === 'accepted' && payload.success === true) {
    // Only the authenticated admission envelope names the new conversation. A
    // worker's return value, assistant text or keepalive isn't a navigation target.
    if (typeof payload.instance_id === 'string' && typeof payload.user_log_id === 'string') {
      onAccepted({ instanceId: payload.instance_id, userLogId: payload.user_log_id })
    } else onAccepted()
    return null
  }
  if ((event === 'completed' || payload.type === 'completed') && payload.success === true) {
    return { success: true, status: 200, data: payload.data ?? payload }
  }
  return null // An accepted event is not evidence of success.
}

export async function consumeApiEventStream<T>(response: Response, onAccepted?: OnStreamAccepted): Promise<ApiResponse<T>> {
  const reader = response.body?.getReader()
  if (!reader) return streamFailure('The assistant response stream is missing.', 'ASSISTANT_STREAM_MISSING')

  let detached = false
  let idleTimer: ReturnType<typeof setTimeout>
  let resetIdle!: () => void
  const idle = new Promise<ApiResponse<T>>(resolve => {
    resetIdle = () => {
      clearTimeout(idleTimer)
      idleTimer = setTimeout(() => {
        detached = true
        onAccepted = undefined
        resolve(streamFailure('The assistant connection is quiet. Check this turn for updates before sending again.', 'ASSISTANT_STREAM_IDLE'))
      }, STREAM_IDLE_MS)
    }
  })
  resetIdle()
  // The proxy aborts its upstream request and releases the execution lease on
  // disconnect. Hand the UI off to persisted turn status, not a second POST or
  // a reader cancellation. The same read loop drains to EOF or its original cap.
  const reading = readStream<T>(reader, address => onAccepted?.(address), () => detached, resetIdle)
  try {
    return await Promise.race([reading, idle])
  } finally {
    clearTimeout(idleTimer!)
  }
}

async function readStream<T>(reader: ReadableStreamDefaultReader<Uint8Array>, onAccepted: OnStreamAccepted,
  isDetached: () => boolean, resetIdle: () => void): Promise<ApiResponse<T>> {
  const decoder = new TextDecoder()
  let buffer = ''
  const deadline = Date.now() + STREAM_TIMEOUT_MS
  try {
    while (true) {
      if (Date.now() >= deadline) throw new Error('Assistant stream deadline exceeded.')
      const { value, done } = await withTimeout(
        reader.read(),
        Math.max(1, deadline - Date.now()),
        'The assistant response timed out. The workflow may still be running. Check the conversation before sending again.',
      )
      if (isDetached() && !done) {
        buffer = ''
        continue // No late callbacks, parsing or accumulation after handoff.
      }
      if (!done && value.byteLength > 0) resetIdle()
      buffer += decoder.decode(value, { stream: !done })
      let boundary: RegExpExecArray | null
      while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
        const frame = buffer.slice(0, boundary.index)
        buffer = buffer.slice(boundary.index + boundary[0].length)
        if (frame.length > MAX_EVENT_CHARACTERS) throw new Error('Assistant response event is too large.')
        const result = readEvent<T>(frame, onAccepted)
        if (result) return result
      }
      if (buffer.length > MAX_EVENT_CHARACTERS) throw new Error('Assistant response event is too large.')
      if (done) {
        return streamFailure(
          'The assistant connection ended before completion was confirmed. Check the conversation before sending again.',
          'ASSISTANT_STREAM_INCOMPLETE',
        )
      }
    }
  } catch {
    return streamFailure(
      'The assistant connection was interrupted or timed out. The workflow may still be running. Check the conversation before sending again.',
      'ASSISTANT_STREAM_INTERRUPTED',
    )
  } finally {
    // Do not let a stalled cancellation hide the terminal result from the UI.
    void reader.cancel().catch(() => {}).finally(() => reader.releaseLock())
  }
}