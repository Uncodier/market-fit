import { useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { apiClient } from '@/app/services/api-client-service'
import { BusinessLinks } from '@/app/people/business-links'
import type { Business } from '@/app/people/business'
import { useBusinessCopy } from '@/app/people/business-copy'

export function BusinessReference({ siteId, leadId }: { siteId: string; leadId: string }) {
  const copy = useBusinessCopy()
  const [business, setBusiness] = useState<Business>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const toggle = async () => {
    if (business) return setBusiness(undefined)
    setLoading(true)
    setError(false)
    try {
      const response = await apiClient.post<Business>('/api/finder/businesses', {
        action: 'details', site_id: siteId, leadId,
      }, { includeAuth: true })
      if (response.success && response.data?.id) setBusiness(response.data)
      else setError(true)
    } catch { setError(true) } finally { setLoading(false) }
  }
  return <div className="mb-3 space-y-2 text-sm">
    <Button size="sm" variant="outline" onClick={toggle} disabled={loading} aria-expanded={!!business}>
      {loading ? copy.loading : business ? copy.hide : copy.details}
    </Button>
    {error && <p role="alert">{copy.failed}</p>}
    {business && <div className="rounded-lg border p-3 space-y-1 break-words">
      <strong>{business.name}</strong>
      <p>{business.category}</p><p>{business.address}</p>
      {business.phone && <a className="block underline" href={`tel:${business.phone}`}>{business.phone}</a>}
      {business.website && <a className="block underline" href={business.website} target="_blank" rel="noopener noreferrer">{business.website}</a>}
      <BusinessLinks business={business} />
    </div>}
  </div>
}