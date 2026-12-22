import type { Business } from './business'

export function BusinessLinks({ business }: { business: Business }) {
  return <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
    <a className="font-medium whitespace-nowrap hover:underline" href={business.mapsUrl} target="_blank" rel="noopener noreferrer" translate="no">Google Maps</a>
    {business.attributions.map(({ name, url }, i) => <a key={i} href={url} target="_blank" rel="noopener noreferrer">{name}</a>)}
  </div>
}