export const effortLevels = ['low', 'medium', 'high'] as const
export type ReasoningEffort = typeof effortLevels[number]

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return effortLevels.some(level => level === value)
}

export function effortField(activity: string, value?: ReasoningEffort) {
  if (activity !== 'ask' || value === undefined) return {}
  if (!isReasoningEffort(value)) throw new Error('Invalid reasoning effort.')
  return { reasoning_effort: value }
}