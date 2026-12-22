import { z } from 'zod'
import placeTypes from './google-place-types.json'

// Google Places Text Search (New): use Table A only. Free is a response-only price.
export const priceLevels = ['PRICE_LEVEL_INEXPENSIVE', 'PRICE_LEVEL_MODERATE', 'PRICE_LEVEL_EXPENSIVE', 'PRICE_LEVEL_VERY_EXPENSIVE'] as const
export const connectors = ['J1772', 'TYPE_2', 'CHADEMO', 'CCS_COMBO_1', 'CCS_COMBO_2', 'TESLA', 'NACS',
  'UNSPECIFIED_GB_T', 'UNSPECIFIED_WALL_OUTLET', 'OTHER'] as const
export const languages = `af am ar az be bg bn bs ca cs da de el en en-AU en-GB es es-419 et eu fa fi fil fr fr-CA gl gu hi hr hu hy id is it iw ja ka kk km kn ko ky lo lt lv mk ml mn mr ms my ne nl no pa pl pt pt-BR pt-PT ro ru si sk sl sq sr sr-Latn sv sw ta te th tr uk ur uz vi zh zh-CN zh-HK zh-TW zu`.split(' ')
export const maxPostalCodes = 5
export const postalCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9 -]{0,10}[A-Z0-9]$/)
export const normalizePostal = (value: string) => value.toUpperCase().replace(/[ -]/g, '')

export function parsePostalCodes(values: string[], draft: string) {
  const unique = new Map<string, string>()
  for (const raw of [...values, ...draft.split(/[,;\n]+/)]) {
    const code = raw.trim().toUpperCase().replace(/\s+/g, ' ')
    if (!code) continue
    const parts = /^\d{4,6}( +\d{4,6})+$/.test(code) ? code.split(' ') : [code]
    for (const part of parts) {
      unique.set(normalizePostal(part), part)
      // Keep one overflow chip for validation without rendering a pasted spreadsheet.
      if (unique.size > maxPostalCodes) return Array.from(unique.values())
    }
  }
  return Array.from(unique.values())
}

const point = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).strict()
const rectangle = z.object({ low: point, high: point }).strict().refine(({ low, high }) => {
  const width = (high.longitude - low.longitude + 360) % 360
  return high.latitude > low.latitude && width > 0 && width <= 180
})
const area = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('circle'), center: point, radius: z.number().min(0).max(50000) }).strict(),
  z.object({ mode: z.literal('bias'), rectangle }).strict(),
  z.object({ mode: z.literal('restrict'), rectangle }).strict(),
])

const routing = z.object({
  origin: point.optional(), travelMode: z.enum(['DRIVE', 'TWO_WHEELER', 'WALK', 'BICYCLE']),
  routingPreference: z.enum(['TRAFFIC_UNAWARE', 'TRAFFIC_AWARE', 'TRAFFIC_AWARE_OPTIMAL']).optional(),
  routeModifiers: z.object({ avoidTolls: z.boolean().optional(), avoidHighways: z.boolean().optional(),
    avoidFerries: z.boolean().optional(), avoidIndoor: z.boolean().optional() }).strict().optional(),
}).strict().refine(({ travelMode, routingPreference, routeModifiers: mods }) => {
  if (travelMode === 'DRIVE' || travelMode === 'TWO_WHEELER') return !mods?.avoidIndoor
  return !routingPreference && !mods?.avoidTolls && !mods?.avoidHighways && !mods?.avoidFerries &&
    (!mods?.avoidIndoor || travelMode === 'WALK')
})

const regions = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' })
export const filters = z.object({
  query: z.string().trim().min(2).max(180), location: z.string().trim().max(120).optional(),
  language: z.string().refine(code => languages.includes(code)).default('en'),
  regionCode: z.string().regex(/^[A-Z]{2}$/).refine(code => /^[A-Z]{2}$/.test(code) && !!regions.of(code) && !['ZZ', 'XA', 'XB'].includes(code)).optional(),
  includedType: z.string().refine(value => placeTypes.includes(value)).optional(),
  strictTypeFiltering: z.boolean().optional(), openNow: z.boolean().optional(),
  includePureServiceAreaBusinesses: z.boolean().optional(), includeFutureOpeningBusinesses: z.boolean().optional(),
  minRating: z.number().min(0).max(5).multipleOf(0.5).optional(),
  priceLevels: z.array(z.enum(priceLevels)).min(1).max(4).optional(),
  rankPreference: z.enum(['RELEVANCE', 'DISTANCE']).optional(), pageSize: z.number().int().min(1).max(20).default(10),
  area: area.optional(), minimumChargingRateKw: z.number().finite().nonnegative().optional(),
  connectorTypes: z.array(z.enum(connectors)).min(1).max(connectors.length).optional(),
  polyline: z.string().min(4).max(3000).regex(/^[?-~]+$/).optional(), routing: routing.optional(),
}).strict()

export type BusinessFilters = z.infer<typeof filters>
export function validCombination(value: BusinessFilters) {
  return (!value.strictTypeFiltering || !!value.includedType) &&
    (!value.routing || !!value.routing.origin || !!value.polyline)
}

export const defaultDraft = {
  query: '', location: '', postalCodes: [] as string[], postalInput: '', regionCode: '', language: '',
  includedType: '', strictTypeFiltering: false, openNow: false, includePureServiceAreaBusinesses: false,
  includeFutureOpeningBusinesses: false, minRating: '', prices: [] as string[], rankPreference: '', pageSize: '10',
  area: '', latitude: '', longitude: '', radius: '5000', north: '', east: '',
  charging: '', connectors: [] as string[], polyline: '', travelMode: '', originLat: '', originLng: '',
  routingPreference: '', avoidTolls: false, avoidHighways: false, avoidFerries: false, avoidIndoor: false,
}
export type BusinessDraft = typeof defaultDraft

function coordinate(lat: string, lng: string) {
  return { latitude: lat.trim() ? Number(lat) : NaN, longitude: lng.trim() ? Number(lng) : NaN }
}

export function buildFilters(d: BusinessDraft, locale = 'en') {
  const codes = parsePostalCodes(d.postalCodes, d.postalInput)
  if (codes.length > maxPostalCodes || codes.some(code => !postalCode.safeParse(code).success)) return { error: 'postal' } as const
  const low = coordinate(d.latitude, d.longitude)
  const area = d.area === 'circle' ? { mode: d.area, center: low, radius: d.radius ? Number(d.radius) : NaN }
    : d.area ? { mode: d.area, rectangle: { low, high: coordinate(d.north, d.east) } } : undefined
  const motor = ['DRIVE', 'TWO_WHEELER'].includes(d.travelMode)
  const routeModifiers = motor ? { avoidTolls: d.avoidTolls, avoidHighways: d.avoidHighways, avoidFerries: d.avoidFerries }
    : d.travelMode === 'WALK' ? { avoidIndoor: d.avoidIndoor } : undefined
  const parsed = filters.safeParse({
    query: d.query.trim() || d.includedType.replaceAll('_', ' '), location: d.location,
    regionCode: d.regionCode || undefined, language: d.language || locale,
    includedType: d.includedType || undefined, strictTypeFiltering: d.strictTypeFiltering || undefined,
    openNow: d.openNow || undefined, includePureServiceAreaBusinesses: d.includePureServiceAreaBusinesses || undefined,
    includeFutureOpeningBusinesses: d.includeFutureOpeningBusinesses || undefined,
    minRating: d.minRating ? Number(d.minRating) : undefined, priceLevels: d.prices.length ? d.prices : undefined,
    rankPreference: d.rankPreference || undefined, pageSize: Number(d.pageSize), area,
    minimumChargingRateKw: d.charging ? Number(d.charging) : undefined,
    connectorTypes: d.connectors.length ? d.connectors : undefined, polyline: d.polyline.trim() || undefined,
    routing: d.travelMode ? { travelMode: d.travelMode, routeModifiers,
      origin: d.originLat || d.originLng ? coordinate(d.originLat, d.originLng) : undefined,
      routingPreference: motor && d.routingPreference || undefined } : undefined,
  })
  if (!parsed.success) return { error: String(parsed.error.issues[0].path[0]) }
  if (!validCombination(parsed.data)) return { error: 'routing' }
  return { filters: parsed.data, codes }
}