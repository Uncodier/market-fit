"use client"

import { useLocalization } from '@/app/context/LocalizationContext'
import { ConcentricCircles } from './icons'
import { Select, SelectContent, SelectIconTrigger, SelectItem } from './select'

type GroupingOption = { value: string; label: string }

export function GroupingSelector({ value, onChange, defaults, suggestions = [], label }: {
  value: string
  onChange: (value: string) => void
  defaults: readonly GroupingOption[]
  suggestions?: readonly GroupingOption[]
  label?: string
}) {
  const { t } = useLocalization()
  const title = label ?? t('collectionGrouping.label')
  const options = [...defaults, ...suggestions]
  const active = options.find(option => option.value === value)

  return <Select value={value} onValueChange={onChange}>
    <SelectIconTrigger label={title} tooltipLabel={active ? `${title}: ${active.label}` : title}>
      <ConcentricCircles className="h-4 w-4" aria-hidden />
    </SelectIconTrigger>
    <SelectContent>
      {options.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
    </SelectContent>
  </Select>
}