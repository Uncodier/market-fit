import { useEffect, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { apiClient } from '@/app/services/api-client-service'
import { BusinessLinks } from '@/app/people/business-links'
import { webLink, type Business } from '@/app/people/business'
import { useBusinessCopy } from '@/app/people/business-copy'
import type { Lead } from '../types'

export function hasBusinessReference(lead: Lead): lead is Lead & { site_id: string; company: { google_place_id: string } } {
  const placeId = lead.company?.google_place_id
  return !!lead.site_id && typeof placeId === 'string' && !!placeId.trim()
}

type ReferenceProps = { siteId: string; leadId: string; company?: Lead['company'] }

export function BusinessReference({ siteId, leadId, company }: ReferenceProps) {
  const copy = useBusinessCopy()
  const placeId = company?.google_place_id
  const website = webLink(company?.website)
  const [business, setBusiness] = useState<Business | null>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const response = await apiClient.post<Business>('/api/finder/businesses', {
        action: 'details', site_id: siteId, leadId,
      }, { includeAuth: true })
      const place = response.data
      if (!cancelled) setBusiness(response.success && place?.id && (!placeId || place.id === placeId) ? place : null)
    }
    void load().catch(() => { if (!cancelled) setBusiness(null) })
    return () => { cancelled = true }
  }, [siteId, leadId, placeId, attempt])

  return <div className="mb-3 space-y-2 text-sm">
    {company?.name && (!business || company.name !== business.name || (website && !business.website)) && (
      <div className="break-words">
        <strong>{company.name}</strong>
        {website && <a className="block underline" href={website} target="_blank" rel="noopener noreferrer">{website}</a>}
      </div>
    )}
    {business === undefined && <p role="status">{copy.loading}</p>}
    {business === null && <div role="alert">
      <p>{copy.failed}</p>
      <Button size="sm" variant="outline" onClick={() => { setBusiness(undefined); setAttempt(n => n + 1) }}>
        {copy.retry}
      </Button>
    </div>}
    {business && <div className="rounded-lg border p-3 space-y-1 break-words">
      <strong>{business.name}</strong>
      <p>{business.category}</p><p>{business.address}</p>
      {business.phone && <a className="block underline" href={`tel:${business.phone}`}>{business.phone}</a>}
      {business.website && <a className="block underline" href={business.website} target="_blank" rel="noopener noreferrer">{business.website}</a>}
      <BusinessLinks business={business} />
    </div>}
  </div>
}