import type { CanvasReply } from '@/app/robots/canvas-chat-context'
import type { ConversationRow } from './conversation'
import type { ProcessedTimelineItem } from './utils'

// Keep historical saves and errors, but hide legacy placeholders and notices
// already represented by a validated live receipt.
export function visibleCanvasTimeline(items: ProcessedTimelineItem[], replies?: CanvasReply[]) {
  const delivered = new Set(replies?.filter(reply => reply.receipt && reply.userLogId)
    .map(reply => `${reply.instanceId}:${reply.userLogId}`))
  return items.filter(({ type, data }) => {
    if (type !== 'log' || data.log_type !== 'system' || data.level !== 'info' ||
        (data.details?.source !== 'canvas_tool' && data.details?.source !== 'resource_tool') || data.details.response_type !== 'operational_notice') return true
    const event = data.details.event
    if (event === 'resource_private_reply' || event === 'canvas_private_reply' || (!event && data.message === 'Robots returned a private Canvas response.')) return false
    if (!data.parent_log_id || data.parent_log_id !== data.details.user_log_id ||
        !delivered.has(`${data.instance_id}:${data.parent_log_id}`)) return true
    if (event) return event !== 'resource_receipt' && event !== 'canvas_receipt'
    return !/^(?:Robots saved Canvas revision \d+|Canvas revision \d+ was unchanged)\.$/.test(data.message)
  })
}

export function withCanvasReplies(rows: ConversationRow[], replies?: CanvasReply[], instance?: string): ConversationRow[] {
  if (!replies?.length) return rows
  const result = [...rows]
  for (const { requestId, text, receipt, persisted } of replies) {
    if (persisted && !receipt) continue
    const parent = result.findIndex(row => row.id === `log-request-${instance}-${requestId}`)
    // No Markdown, HTML, auto-linkification, or asset fetches from a Canvas answer.
    result.splice(parent === -1 ? result.length : parent + 1, 0, { kind: 'answer', id: `canvas-answer-${requestId}`,
      content: <p className="whitespace-pre-wrap">{(!persisted && text) || (receipt?.changed ? 'Canvas saved.' : 'Canvas unchanged.')}</p>,
      detail: receipt && <a href={receipt.editor_path} target="_blank" rel="noopener noreferrer" className="underline">
        View saved version {receipt.version}</a> })
  }
  return result
}