export type Business = {
  id: string
  name: string
  address?: string
  category?: string
  phone?: string
  website?: string
  mapsUrl?: string
  rating?: number
  reviews?: number
  postalCode?: string
  price?: string
  openNow?: boolean
  openingSoon?: boolean
  serviceArea?: boolean
  route?: { distance: number; minutes: number; url?: string }
  attributions: { name: string; url?: string }[]
}

export type BusinessPage = { businesses: Business[]; nextPageToken?: string }

export function webLink(value?: string) {
  if (!value) return
  try {
    const url = new URL(value)
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href
  } catch { /* Ignore malformed provider links. */ }
}

// Shared hosting and social profile domains do not identify the employer.
export function employerDomain(website?: string) {
  const link = webLink(website)
  if (!link) return
  const domain = new URL(link).hostname.replace(/^www\./, '')
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) return
  if (/(^|\.)(facebook\.com|instagram\.com|linkedin\.com|sites\.google\.com|google\.com|business\.site|linktr\.ee|wa\.me|tiktok\.com|x\.com|twitter\.com|youtube\.com|wixsite\.com|wordpress\.com|square\.site|yelp\.com|maps\.app\.goo\.gl)$/.test(domain)) return
  return domain
}