'use client'

import type { ReactNode } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'

export function LocationKioskTabs({ locations, selected, onSelect, label, labelledBy, children }: {
  locations: { id: string; name: string }[]; selected: string; onSelect: (id:string)=>void
  label: string; labelledBy: string; children: ReactNode
}) {
  if (locations.length === 1) return <div role="group" aria-labelledby={labelledBy}>{children}</div>
  return <Tabs value={selected} onValueChange={onSelect} className="min-w-0 space-y-4">
    <TabsList aria-label={label} className="flex h-auto w-full flex-wrap justify-start gap-0.5 p-0.5">
      {locations.map(location=><TabsTrigger key={location.id} value={location.id} className="min-h-7 min-w-0 max-w-full flex-auto px-2.5 py-1 text-xs whitespace-normal break-words [overflow-wrap:anywhere] sm:flex-none">
        {location.name}
      </TabsTrigger>)}
    </TabsList>
    <TabsContent value={selected} className="mt-0 min-w-0">{children}</TabsContent>
  </Tabs>
}