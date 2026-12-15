import type { InstanceMember } from '@/lib/robots/instance-members'

export type MentionRecipient = Pick<InstanceMember, 'userId' | 'name'> & { extendAccess: boolean }
export type MentionSpan = MentionRecipient & { start: number }

// Track selected spans, not names: typing a name (even a duplicate display name)
// is never consent to notify or share. Drop spans touched by a replacement.
export function updateMentionSpans(before: string, after: string, spans: MentionSpan[]): MentionSpan[] {
  if (!spans.length || before === after) return spans
  const commonLength = Math.min(before.length, after.length)
  let prefix = 0
  while (prefix < commonLength && before[prefix] === after[prefix]) prefix++
  let suffix = 0
  while (suffix < commonLength &&
    before[before.length - suffix - 1] === after[after.length - suffix - 1]) suffix++
  // Repeated text can admit multiple equivalent edits (e.g. removing one of
  // two identical @names). Only keep spans unchanged in every interpretation.
  const safePrefix = Math.min(prefix, commonLength - suffix)
  const safeSuffix = Math.min(suffix, commonLength - prefix)
  return spans.flatMap(span => {
    const length = span.name.length + 1
    const start = span.start + length <= safePrefix ? span.start :
      span.start >= before.length - safeSuffix ? span.start + after.length - before.length : -1
    if (start < 0 || after.slice(start, start + length) !== `@${span.name}` ||
        (start > 0 && !/\s/u.test(after[start - 1])) || /[\p{L}\p{N}_]/u.test(after[start + length] ?? '')) return []
    return [{ ...span, start }]
  })
}