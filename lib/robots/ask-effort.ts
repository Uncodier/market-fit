export const basicEfforts = ['low', 'medium', 'high'] as const
export const effortLevels = [...basicEfforts, 'xhigh', 'max',
  'astra-low', 'astra-medium', 'astra-high', 'astra-xhigh', 'astra-max'] as const
export type ReasoningEffort = typeof effortLevels[number]
export const defaultEffort: ReasoningEffort = 'medium'
export const brainModels = ['openai/gpt-6.2-sol', 'openai/gpt-6.3-astra'] as const

export function effortName(level: ReasoningEffort) {
  return level.replace(/^astra-/, '')
}

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return effortLevels.some(level => level === value)
}

export function effortField(activity: string, value?: ReasoningEffort) {
  if (activity !== 'ask' || value === undefined) return {}
  if (!isReasoningEffort(value)) throw new Error('Invalid reasoning effort.')
  return { reasoning_effort: value }
}