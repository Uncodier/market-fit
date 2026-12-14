import type { CanvasRange } from '@/lib/canvas/document'

/** The textarea API normalizes CR and CRLF to LF, but uses the same UTF-16 units
 * as the source parser for everything else (including surrogate pairs). */
export const textareaText = (raw: string) => raw.replace(/\r\n?/g, '\n')

export function rawRange(raw: string, { start, end }: CanvasRange): CanvasRange {
  let view = 0, source = 0
  function advance(to: number) {
    while (view < to && source < raw.length) {
      if (raw[source++] === '\r' && raw[source] === '\n') source++
      view++
    }
    return source
  }
  return { start: advance(start), end: advance(end) }
}

export type BeforeEdit = CanvasRange & { inputType: string }

/** Resolve one input against the immediately preceding view, not the view at
 * focus/blur. Equal runs of LFs can have *different* source representations. */
export function editSource(raw: string, next: string, before: BeforeEdit | null, caret: number) {
  const prev = textareaText(raw)
  if (prev === next) return raw
  const delta = next.length - prev.length
  function fits(start: number, end: number) {
    return start >= 0 && start <= end && end <= prev.length && end + delta >= start &&
      next.startsWith(prev.slice(0, start)) && next.endsWith(prev.slice(end))
  }
  function splice(start: number, end: number) {
    const r = rawRange(raw, { start, end })
    const prefix = raw.slice(0, r.start), tail = next.slice(start, end + delta) + raw.slice(r.end)
    // Removing text (or inserting LF) after a lone CR can accidentally form a
    // CRLF across the splice. Complete the first break so both remain visible.
    return prefix + (prefix.endsWith('\r') && tail.startsWith('\n') ? '\n' : '') + tail
  }
  if (before) {
    let { start, end } = before
    if (start === end && delta < 0 && before.inputType.startsWith('delete')) {
      if (before.inputType.endsWith('Backward')) start += delta
      if (before.inputType.endsWith('Forward')) end -= delta
    }
    if (fits(start, end)) return splice(start, end)
  }
  // When beforeinput is missing (or the browser replaced a different range,
  // e.g. autocorrect), prefer the shortest splice ending at the new caret.
  let start = 0
  while (start < prev.length && start < next.length && prev[start] === next[start]) start++
  const atCaret = Math.min(start, caret, caret - delta)
  if (fits(atCaret, caret - delta)) {
    // A programmatic input may leave the caret at EOF. Don't turn an entire
    // unchanged suffix (and all its newlines) into freshly inserted text.
    let end = caret - delta
    while (end > atCaret && end + delta > atCaret && prev[end - 1] === next[end + delta - 1]) end--
    return splice(atCaret, end)
  }
  let end = prev.length
  while (end > start && end + delta > start && prev[end - 1] === next[end + delta - 1]) end--
  return splice(start, end)
}
