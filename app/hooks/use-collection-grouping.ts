"use client"

import { useMemo, useState } from 'react'
import { suggestGroupingFields, type GroupingField } from '@/lib/collections/grouping'

export function useCollectionGrouping<T>(
  rows: readonly T[], candidates: readonly GroupingField<T>[], defaults: string | readonly [string, ...string[]],
) {
  const defaultValues = useMemo(() => typeof defaults === 'string' ? [defaults] : defaults, [defaults])
  const suggestions = useMemo(() => suggestGroupingFields(rows, candidates, defaultValues), [rows, candidates, defaultValues])
  const [requested, onChange] = useState<string | null>(null)
  const field = suggestions.find(option => option.value === requested)
  // A previous choice can disappear after filtering, paging or switching collections.
  const value = field?.value ?? (requested && defaultValues.includes(requested) ? requested : defaultValues[0])
  return { value, onChange, suggestions, field }
}