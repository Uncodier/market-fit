import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { apiClient } from '@/app/services/api-client-service'
import type { Business } from './business'
import { useBusinessCopy } from './business-copy'
import { lookupEmployer } from './business-employees'
import type { BusinessFilters } from './business-filters'
import type { FinderScopeCheck } from './use-finder-session-scope'

export function useBusinessLeads(siteId: string | undefined, capture: () => FinderScopeCheck, filters?: BusinessFilters) {
  const copy = useBusinessCopy()
  const [leads, setLeads] = useState(new Map<string, string>())
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState(new Map<string, string>())
  const active = useRef<FinderScopeCheck | null>(null)

  const reset = () => {
    active.current = null
    setSaving(false)
    setErrors(new Map())
  }

  const save = async (places: Business[]) => {
    const canSend = capture()
    if (!siteId || active.current || !canSend()) return
    active.current = canSend
    setSaving(true)
    const saved = new Set<string>()
    const label = [filters?.query, filters?.location].filter(Boolean).join(' · ').slice(0, 140)
    try {
      for (const place of places) {
        if (!canSend()) return
        if (leads.has(place.id)) continue
        try {
          // An optional label lookup never triggers a paid employee search.
          const employer = await lookupEmployer(place, siteId).catch(() => undefined)
          if (!canSend()) return
          const response = await apiClient.post<{ leadId: string }>('/api/finder/businesses', {
            action: 'lead', site_id: siteId, placeId: place.id,
            ...(employer ? { organizationName: employer.name.slice(0, 160) } : { label }),
          }, { includeAuth: true, canSend })
          if (!canSend()) return
          const leadId = response.data?.leadId
          if (!response.success || !leadId) throw new Error(response.error?.message || copy.leadError)
          saved.add(place.id)
          setLeads(previous => new Map(previous).set(place.id, leadId))
          setErrors(previous => {
            const next = new Map(previous)
            next.delete(place.id)
            return next
          })
        } catch (cause) {
          if (!canSend()) return
          const message = cause instanceof Error ? cause.message : copy.leadError
          setErrors(previous => new Map(previous).set(place.id, message))
        }
      }
      if (saved.size) toast.success(`${copy.saved}: ${saved.size}`)
      return saved
    } finally {
      if (active.current === canSend) {
        active.current = null
        setSaving(false)
      }
    }
  }
  return { leads, saving, errors, save, reset }
}