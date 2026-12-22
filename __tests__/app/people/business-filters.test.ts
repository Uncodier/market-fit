import { buildFilters, defaultDraft, parsePostalCodes } from '@/app/people/business-filters'

it('supports category-only searches, language overrides and optional EV filters', () => {
  const prepared = buildFilters({ ...defaultDraft, includedType: 'electric_vehicle_charging_station',
    strictTypeFiltering: true, charging: '25.5', connectors: ['TYPE_2', 'J1772'], language: 'es-419', regionCode: 'MX' })
  expect(prepared.filters).toMatchObject({ query: 'electric vehicle charging station', language: 'es-419',
    includedType: 'electric_vehicle_charging_station', strictTypeFiltering: true, regionCode: 'MX',
    connectorTypes: ['TYPE_2', 'J1772'], minimumChargingRateKw: 25.5 })
})

it('validates coordinates even when the card is closed and distinguishes zero from missing', () => {
  const draft = { ...defaultDraft, query: 'Shops', area: 'circle', latitude: '0', longitude: '0' }
  expect(buildFilters(draft).filters?.area).toEqual({ mode: 'circle', center: { latitude: 0, longitude: 0 }, radius: 5000 })
  expect(buildFilters({ ...draft, longitude: '' }).error).toBe('area')
  expect(buildFilters({ ...draft, area: 'restrict', east: '3', north: '4' }).filters?.area).toEqual({
    mode: 'restrict', rectangle: { low: { latitude: 0, longitude: 0 }, high: { latitude: 4, longitude: 3 } },
  })
})

it('submits only modifiers that apply to the travel mode', () => {
  const draft = { ...defaultDraft, query: 'Shop', travelMode: 'WALK', avoidTolls: true, avoidIndoor: true }
  expect(buildFilters(draft).error).toBe('routing')
  expect(buildFilters({ ...draft, originLat: '20', originLng: '-90' }).filters?.routing).toEqual({
    travelMode: 'WALK', origin: { latitude: 20, longitude: -90 }, routeModifiers: { avoidIndoor: true },
  })
})

it('preserves postal zeroes and normalizes duplicate international formats', () => {
  expect(parsePostalCodes(['01000', 'K1A 0B1'], '01000; k1a0b1, SW1A 1AA\n90210')).toEqual(['01000', 'K1A0B1', 'SW1A 1AA', '90210'])
  expect(buildFilters({ ...defaultDraft, query: 'Food', postalInput: '01000, !!!' }).error).toBe('postal')
})