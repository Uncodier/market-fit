import { Input } from '@/app/components/ui/input'
import { Checkbox } from '@/app/components/ui/checkbox'
import { connectors, type BusinessDraft } from './business-filters'
import type { BusinessControls } from './business-filter-fields'

const plugNames = ['J1772', 'Type 2', 'CHAdeMO', 'CCS 1', 'CCS 2', 'Tesla', 'NACS', 'GB/T', 'AC', 'Other']

export function AdvancedBusinessFields({ d, update, card, toggle, select, es }: BusinessControls) {
  const motor = d.travelMode === 'DRIVE' || d.travelMode === 'TWO_WHEELER'
  const number = (field: keyof BusinessDraft, label: string, min: number, max?: number) =>
    <label className="block min-w-0 text-xs text-muted-foreground">{label}
      <Input type="number" step="any" min={min} max={max} value={String(d[field])} className="mt-1.5 h-10 text-foreground"
        onChange={event => update({ [field]: event.target.value })} />
    </label>
  const coordinates = (lat: keyof BusinessDraft, lng: keyof BusinessDraft, label: string) =>
    <fieldset><legend className="text-sm font-medium mb-2">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        {number(lat, es ? 'Latitud' : 'Latitude', -90, 90)}
        {number(lng, es ? 'Longitud' : 'Longitude', -180, 180)}
      </div>
    </fieldset>
  return <>
    {card(es ? 'Radio y límites' : 'Radius & bounds', ['area', 'latitude', 'longitude', 'radius', 'north', 'east'], <>
      {select('area', es ? 'Área de búsqueda' : 'Search area', {
        default: es ? 'Sin límites' : 'No bounds', circle: es ? 'Preferir un radio' : 'Prefer a radius',
        bias: es ? 'Preferir un rectángulo' : 'Prefer a rectangle', restrict: es ? 'Limitar a un rectángulo' : 'Restrict to a rectangle',
      }, area => update({ area, latitude: '', longitude: '', radius: '5000', north: '', east: '' }))}
      {d.area === 'circle' ? <>
        {coordinates('latitude', 'longitude', es ? 'Centro' : 'Center')}
        {number('radius', es ? 'Radio en metros (máx. 50 000)' : 'Radius in meters (max 50,000)', 0, 50000)}
      </> : d.area && <>
        {coordinates('latitude', 'longitude', es ? 'Suroeste' : 'Southwest')}
        {coordinates('north', 'east', es ? 'Noreste' : 'Northeast')}
      </>}
      {d.area && d.area !== 'restrict' && <p className="text-xs text-muted-foreground">
        {es ? 'Google puede mostrar lugares fuera del área. La ubicación escrita tiene prioridad.' : 'Google may return nearby places outside the area. An explicit location can override this preference.'}
      </p>}
    </>)}
    {card(es ? 'Rutas y transporte' : 'Routes & travel', ['polyline', 'travelMode', 'originLat', 'originLng', 'routingPreference',
      'avoidHighways', 'avoidTolls', 'avoidFerries', 'avoidIndoor'], <>
      <label className="block text-xs text-muted-foreground">{es ? 'Ruta codificada de Google Routes' : 'Google Routes encoded polyline'}
        <Input className="mt-1.5 h-10 text-foreground" maxLength={3000} value={d.polyline} placeholder={es ? 'Opcional' : 'Optional'}
          onChange={event => update({ polyline: event.target.value })} />
      </label>
      {select('travelMode', es ? 'Calcular recorrido' : 'Calculate travel', {
        default: es ? 'No calcular' : 'Off', DRIVE: es ? 'Auto' : 'Drive', WALK: es ? 'A pie' : 'Walk',
        BICYCLE: es ? 'Bicicleta' : 'Bicycle', TWO_WHEELER: es ? 'Moto' : 'Motorcycle',
      }, travelMode => update({ travelMode, routingPreference: '', avoidTolls: false, avoidFerries: false,
        avoidHighways: false, avoidIndoor: false, ...(!travelMode ? { originLat: '', originLng: '' } : {}) }))}
      {d.travelMode && <>
        {coordinates('originLat', 'originLng', es ? 'Origen' : 'Origin')}
        <p className="text-xs text-muted-foreground">{es ? 'Indica el origen o pega una ruta. El cálculo puede tener un costo adicional.'
          : 'Enter an origin or paste a route. Travel estimates may cost extra.'}</p>
        {motor && <>
          {select('routingPreference', es ? 'Tráfico' : 'Traffic', { default: es ? 'Automático' : 'Automatic',
            TRAFFIC_UNAWARE: es ? 'Ignorar tráfico' : 'Ignore traffic', TRAFFIC_AWARE: es ? 'Con tráfico' : 'Traffic aware',
            TRAFFIC_AWARE_OPTIMAL: es ? 'Tráfico óptimo' : 'Optimal traffic' })}
          {toggle('avoidTolls', es ? 'Evitar peajes' : 'Avoid tolls')}
          {toggle('avoidHighways', es ? 'Evitar autopistas' : 'Avoid highways')}
          {toggle('avoidFerries', es ? 'Evitar ferris' : 'Avoid ferries')}
        </>}
        {d.travelMode === 'WALK' && toggle('avoidIndoor', es ? 'Evitar interiores' : 'Avoid indoor routes')}
      </>}
    </>)}
    {card(es ? 'Carga eléctrica' : 'EV charging', ['charging', 'connectors'], <>
      {number('charging', es ? 'Potencia mínima (kW)' : 'Minimum charging rate (kW)', 0)}
      <div className="grid grid-cols-2 gap-3">{connectors.map((plug, i) => <label key={plug} className="flex items-center gap-2 text-xs">
        <Checkbox checked={d.connectors.includes(plug)} onCheckedChange={on => update({
          connectors: on ? [...d.connectors, plug] : d.connectors.filter(value => value !== plug),
        })} />
        {plug === 'OTHER' && es ? 'Otro' : plugNames[i]}
      </label>)}</div>
    </>)}
  </>
}