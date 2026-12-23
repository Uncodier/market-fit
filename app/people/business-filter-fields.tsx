import { useMemo, type ReactNode } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import pricingConfig from '@/app/config/pricing.json'
import { Combobox } from '@/app/components/ui/combobox'
import { Input } from '@/app/components/ui/input'
import { Switch } from '@/app/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/app/components/ui/select'
import { CollapsibleField } from './collapsible-field'
import { ChipsInput } from './chips-input'
import { useBusinessCopy } from './business-copy'
import { defaultDraft, languages, priceLevels, parsePostalCodes, maxPostalCodes, type BusinessDraft } from './business-filters'
import type { PeopleWorkspace } from './use-people-workspace'
import placeTypes from './google-place-types.json'
import { AdvancedBusinessFields } from './business-advanced-fields'

type Props = { business: PeopleWorkspace['business'] }
const searchPrice = pricingConfig.pricing_map.find(item => item.name === 'Places Search')?.cost_per_call
const typeOptions = placeTypes.map(value => {
  const label = value.replaceAll('_', ' ').replace(/^./, first => first.toUpperCase())
  return { value, label, searchText: `${label} ${value}` }
})

function localizedOptions(locale: string, type: 'language' | 'region') {
  const names = new Intl.DisplayNames(locale, { type, fallback: 'none' })
  const codes = type === 'language' ? languages : Array.from({ length: 676 }, (_, i) =>
    String.fromCharCode(65 + Math.floor(i / 26), 65 + i % 26))
  return codes.flatMap(value => {
    const label = names.of(value)
    return label && !['ZZ', 'XA', 'XB'].includes(value) ? [{ value, label: `${label} (${value})` }] : []
  }).sort((a, b) => a.label.localeCompare(b.label, locale))
}

export function BusinessFilterFields({ business }: Props) {
  const { locale = 'en' } = useLocalization()
  const es = locale === 'es'
  const copy = useBusinessCopy()
  const { draft: d, update, prepared } = business
  const regions = useMemo(() => localizedOptions(locale, 'region'), [locale])
  const languageOptions = useMemo(() => localizedOptions(locale, 'language'), [locale])
  const any = es ? 'Cualquiera' : 'Any'
  const automatic = es ? 'Automático' : 'Automatic'
  const combo = { className: 'h-10', searchPlaceholder: es ? 'Buscar…' : 'Search…', emptyMessage: es ? 'Sin resultados' : 'No matches' }
  const codes = parsePostalCodes(d.postalCodes, d.postalInput)
  const invalid = prepared.error
  const card = (title: string, fields: (keyof BusinessDraft)[], content: ReactNode, open = false, count?: number) => {
    const active = fields.filter(key => Array.isArray(d[key]) ? d[key].length : d[key] !== defaultDraft[key]).length
    return <CollapsibleField title={title} defaultOpen={open} countBadge={count ?? active} clearLabel={es ? 'Limpiar' : 'Clear'}
      onClear={() => update(Object.fromEntries(fields.map(key => [key, defaultDraft[key]])))}>
      <div className="space-y-3">{content}</div>
    </CollapsibleField>
  }
  const toggle = (field: keyof BusinessDraft, label: string, disabled = false) =>
    <label className="flex items-center justify-between gap-3 text-sm">{label}
      <Switch aria-label={label} disabled={disabled} checked={!!d[field]} onCheckedChange={checked => update({ [field]: checked })} />
    </label>
  const select = (field: keyof BusinessDraft, label: string, options: Record<string, string>, onChange?: (value: string) => void) =>
    <div className="space-y-1.5"><p className="text-xs text-muted-foreground">{label}</p>
      <Select value={String(d[field] || 'default')} onValueChange={raw => {
        const value = raw === 'default' ? '' : raw
        if (onChange) onChange(value)
        else update({ [field]: value })
      }}>
        <SelectTrigger className="h-10" aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent>{Object.entries(options).map(([key, text]) => <SelectItem key={key} value={key}>{text}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  const section = (title: string) => <h3 className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">{title}</h3>
  return <form id="business-search" className="space-y-4" onSubmit={event => {
    event.preventDefault()
    void business.search()
  }}>
    <div className="space-y-3">
      {section(es ? '🏢 Criterios del negocio' : '🏢 Business criteria')}
      {card(es ? 'Nombre y categoría' : 'Name & category', ['query', 'includedType', 'strictTypeFiltering'], <>
        <label className="block text-sm font-medium">{copy.query}
          <Input className="mt-2 h-10" placeholder={copy.example} maxLength={180}
            value={d.query} onChange={event => update({ query: event.target.value })} />
        </label>
        <Combobox {...combo} key={d.includedType} label={es ? 'Tipo en Google Maps' : 'Google Maps type'}
          placeholder={es ? 'Todos los tipos' : 'All types'} options={typeOptions} value={d.includedType}
          onValueChange={includedType => update({ includedType, strictTypeFiltering: !!includedType && d.strictTypeFiltering })} />
        {d.includedType && toggle('strictTypeFiltering', es ? 'Solo este tipo' : 'Only this type')}
      </>, true)}
      {card(es ? 'Zona y códigos postales' : 'Area & postal codes', ['location', 'regionCode', 'postalCodes', 'postalInput'], <>
        <label className="block text-sm font-medium">{copy.location}
          <Input className="mt-2 h-10" placeholder={copy.locationExample} maxLength={120}
            value={d.location} onChange={event => update({ location: event.target.value })} />
        </label>
        <Combobox {...combo} key={d.regionCode} label={es ? 'Región de Google' : 'Google region'} placeholder={automatic}
          options={regions} value={d.regionCode} onValueChange={regionCode => update({ regionCode })} />
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs text-muted-foreground">
            {es ? 'Códigos postales' : 'Postal codes'}<span>{codes.length}/{maxPostalCodes}</span>
          </div>
          <ChipsInput values={d.postalCodes} inputValue={d.postalInput} ariaLabel={es ? 'Códigos postales' : 'Postal codes'}
            onInputChange={postalInput => update({ postalInput })} onChange={postalCodes => update({ postalCodes })}
            placeholder="01000, 01010, 01020" parse={parsePostalCodes}
            hint={es ? 'Separa con comas o pulsa Enter. Solo se incluyen códigos exactos.' : 'Separate with commas or press Enter. Only exact codes are included.'} />
          {invalid === 'postal' && <p role="alert" className="text-xs text-destructive">
            {es ? 'Usa hasta cinco códigos postales válidos.' : 'Use up to five valid postal codes.'}
          </p>}
        </div>
      </>, true, Number(!!d.location) + Number(!!d.regionCode) + codes.length)}
      {card(es ? 'Disponibilidad' : 'Availability', ['openNow', 'includePureServiceAreaBusinesses', 'includeFutureOpeningBusinesses'], <>
        {toggle('openNow', copy.open)}
        {toggle('includePureServiceAreaBusinesses', es ? 'Incluir servicios sin local' : 'Include service-only businesses')}
        {toggle('includeFutureOpeningBusinesses', es ? 'Incluir próximas aperturas' : 'Include future openings')}
      </>)}
      {card(es ? 'Calificación y precio' : 'Rating & price', ['minRating', 'prices'], <>
        {select('minRating', es ? 'Calificación mínima' : 'Minimum rating', { default: any,
          ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [((i + 1) / 2).toFixed(1), `★ ${((i + 1) / 2).toFixed(1)}+`])) })}
        <p className="text-xs text-muted-foreground">{es ? 'Niveles de precio' : 'Price levels'}</p>
        <div className="grid grid-cols-4 gap-1">{priceLevels.map((price, index) => {
          const selected = d.prices.includes(price)
          return <button type="button" key={price} aria-pressed={selected}
            className="rounded-md border py-2 text-xs font-medium hover:bg-accent aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            onClick={() => update({ prices: selected ? d.prices.filter(value => value !== price) : [...d.prices, price] })}>
            {'$'.repeat(index + 1)}
          </button>
        })}</div>
      </>)}
    </div>
    <div className="space-y-3">
      {section(es ? '⚙️ Opciones de búsqueda' : '⚙️ Search options')}
      {card(es ? 'Orden e idioma' : 'Order & language', ['rankPreference', 'pageSize', 'language'], <>
        {select('rankPreference', es ? 'Ordenar por' : 'Rank by', { default: automatic, RELEVANCE: es ? 'Relevancia' : 'Relevance', DISTANCE: es ? 'Distancia' : 'Distance' })}
        <Combobox {...combo} key={d.language} options={languageOptions} value={d.language} placeholder={automatic}
          label={es ? 'Idioma de resultados' : 'Result language'} onValueChange={language => update({ language })} />
        {select('pageSize', es ? 'Resultados por zona y página' : 'Results per area per page',
          Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, String(i + 1)])))}
      </>)}
      <AdvancedBusinessFields {...{ d, update, card, toggle, select, es }} />
    </div>
    {invalid && invalid !== 'postal' && (invalid !== 'query' || d.query) && <p role="alert" className="text-xs text-destructive">
      {invalid === 'area' ? es ? 'Revisa las coordenadas y el radio o los límites.' : 'Check coordinates and radius or bounds.'
          : invalid === 'routing' || invalid === 'polyline' ? es ? 'Revisa el origen o la ruta codificada.' : 'Check the origin or encoded route.'
            : es ? 'Revisa los filtros de búsqueda.' : 'Check the search filters.'}
    </p>}
  </form>
}

export function BusinessSearchCost({ business }: Props) {
  const { locale } = useLocalization()
  const count = business.prepared.codes?.length || 1
  if (!business.prepared.filters || !searchPrice) return null
  const credits = (count * searchPrice).toFixed(1)
  return <p role="status" className="text-xs text-muted-foreground">
    {locale === 'es'
      ? count === 1 ? `${credits} créditos por búsqueda o página.` : `Hasta ${count} consultas de Google por página · ${credits} créditos.`
      : count === 1 ? `${credits} credits per search or page.` : `Up to ${count} Google requests per page · ${credits} credits.`}
  </p>
}

export type BusinessControls = {
  d: BusinessDraft; update: Props['business']['update']; es: boolean
  card: (title: string, fields: (keyof BusinessDraft)[], content: ReactNode, open?: boolean, count?: number) => ReactNode
  toggle: (field: keyof BusinessDraft, label: string) => ReactNode
  select: (field: keyof BusinessDraft, label: string, options: Record<string, string>, onChange?: (value: string) => void) => ReactNode
}