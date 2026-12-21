import type { ReactNode } from "react"
import { toast } from "sonner"
import WorldMap from "@/app/components/WorldMapLazy"
import { Badge } from "@/app/components/ui/badge"
import { Button } from "@/app/components/ui/button"
import { Copy } from "@/app/components/ui/icons"
import { SectionCard, SectionCardContent, SectionCardHeader } from "@/app/components/ui/section-card"
import { hasPropertyValue } from "@/app/leads/components/PropertyRow"

export function fields(data: unknown): Record<string, unknown> {
  return data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : {}
}

export function labelFor(key: string) {
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ")
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase()
}

export function entries(data: unknown) {
  return Object.entries(fields(data)).filter(([, value]) => hasPropertyValue(value))
}

function Attribute({ value }: { value: unknown }) {
  if (Array.isArray(value)) {
    const items = value.filter(hasPropertyValue)
    if (items.every(item => typeof item === "string" || typeof item === "number")) {
      return (
        <div className="flex flex-wrap gap-1.5">
          {items.map((item, index) => (
            <Badge variant="secondary" className="max-w-full whitespace-normal break-words font-medium" key={index}>{item}</Badge>
          ))}
        </div>
      )
    }
    return (
      <ul className="divide-y divide-border/50">
        {items.map((item, index) => <li className="py-3 first:pt-0 last:pb-0" key={index}><Attribute value={item} /></li>)}
      </ul>
    )
  }
  if (!value || typeof value !== "object") return <span>{String(value)}</span>
  const { name, title, description, ...rest } = fields(value)
  const label = typeof name === "string" ? name : typeof title === "string" ? title : null
  return (
    <div className="space-y-2">
      {label && <p className="font-medium">{label}</p>}
      {typeof description === "string" && <p className="text-sm leading-5 text-muted-foreground">{description}</p>}
      {entries(rest).map(([key, item]) => (
        <div key={key} className={typeof item === "object" ? "space-y-1.5" : "flex flex-wrap items-baseline justify-between gap-x-3"}>
          <span className="text-xs text-muted-foreground">{labelFor(key)}</span>
          <Attribute value={item} />
        </div>
      ))}
    </div>
  )
}

export function AudienceWidget({ title, icon, data, locations }: {
  title: string
  icon: ReactNode
  data: unknown
  locations?: unknown
}) {
  if (!hasPropertyValue(data)) return null
  const places = Array.isArray(locations) ? locations.flatMap(item => {
    const name = typeof item === "string" ? item : fields(item).name
    return typeof name === "string" && name ? [{ name }] : []
  }) : []

  async function copy() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(data, null, 2))
      toast.success(`${title} copied`)
    } catch {
      toast.error("Could not copy to the clipboard")
    }
  }

  return (
    <SectionCard className="min-w-0">
      <SectionCardHeader className="flex-row items-center justify-between px-4 py-3 border-b border-border/50">
        <h3 className="flex items-center gap-2 text-sm font-medium [&>svg]:size-4 [&>svg]:text-muted-foreground">{icon}{title}</h3>
        <Button variant="ghost" size="sm" className="size-7 p-0 text-muted-foreground" aria-label={`Copy ${title}`} onClick={copy}>
          <Copy className="size-3.5" />
        </Button>
      </SectionCardHeader>
      <SectionCardContent className="p-4 space-y-3 text-sm break-words">
        {places.length > 0 && <WorldMap locations={places} height="190px" />}
        <Attribute value={data} />
      </SectionCardContent>
    </SectionCard>
  )
}

export const widgetGrid = "grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] items-start gap-4"