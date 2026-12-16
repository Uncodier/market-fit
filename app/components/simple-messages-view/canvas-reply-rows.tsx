import type { CanvasReply } from '@/app/robots/canvas-chat-context'
import type { ConversationRow } from './conversation'

export function withCanvasReplies(rows: ConversationRow[], replies?: CanvasReply[], instance?: string): ConversationRow[] {
  if (!replies?.length) return rows
  const result = [...rows]
  for (const { requestId, text, receipt } of replies) {
    const parent = result.findIndex(row => row.id === `log-request-${instance}-${requestId}`)
    // No Markdown, HTML, auto-linkification, or asset fetches from a Canvas answer.
    result.splice(parent === -1 ? result.length : parent + 1, 0, { kind: 'answer', id: `canvas-answer-${requestId}`,
      content: <p className="whitespace-pre-wrap">{text}</p>,
      detail: receipt && <a href={receipt.editor_path} target="_blank" rel="noopener noreferrer" className="underline">
        View saved version {receipt.version}</a> })
  }
  return result
}