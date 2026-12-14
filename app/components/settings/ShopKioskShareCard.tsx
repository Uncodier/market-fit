"use client"

import { useEffect, useId, useState, useSyncExternalStore } from "react"
import { QrShareRow } from "./QrShareRow"
import { listLocations } from "@/app/inventory/actions"
import { Button } from "../ui/button"
import { SectionCard } from "../ui/section-card"
import { Store } from "../ui/icons"
import { LocationKioskTabs } from "./location-kiosk-tabs"
import { ShopKioskShareSkeleton } from "./ShopKioskShareSkeleton"
import { selfServiceLocationUrl } from "./share-qr"

const subscribeOrigin = () => () => {}
const browserOrigin = () => window.location.origin
const serverOrigin = () => "https://www.makinari.com"

type LocationOption = { id: string; name: string }
type LocationState = { siteId: string; locations: LocationOption[]; error: boolean }

export function ShopKioskShareCard({ siteId }: { siteId?: string }) {
  const origin = useSyncExternalStore(subscribeOrigin, browserOrigin, serverOrigin)
  const id = useId()
  const [state, setState] = useState<LocationState | null>(null)
  const [selectedId, setSelectedId] = useState("")
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!siteId) return
    let cancelled = false
    async function load() {
      try {
        const result = await listLocations(siteId!)
        if (!cancelled) {
          setState({ siteId: siteId!, locations: result.error ? [] : result.data, error: Boolean(result.error) })
        }
      } catch {
        if (!cancelled) setState({ siteId: siteId!, locations: [], error: true })
      }
    }
    void load()
    return () => { cancelled = true }
  }, [siteId, attempt])

  const current = state?.siteId === siteId ? state : null
  const selected = current?.locations.find((location) => location.id === selectedId) ?? current?.locations[0]
  const url = selected ? selfServiceLocationUrl(selected.id, origin) : ""

  return (
    <section id="shop-kiosk-share" className="min-w-0 space-y-4" aria-labelledby={`${id}-title`}>
      <div>
        <h3 id={`${id}-title`} className="text-lg font-semibold flex items-center gap-2 text-foreground">
          <Store className="h-5 w-5 text-muted-foreground" />
          Location Kiosks
        </h3>
        <p className="text-sm text-muted-foreground mt-1">Share your location&apos;s kiosk link and QR code.</p>
      </div>
      <SectionCard className="space-y-4 p-4 md:p-6">
        {!siteId ? (
          <p className="text-sm text-muted-foreground">Save your store to share location kiosks.</p>
        ) : !current ? (
          <ShopKioskShareSkeleton />
        ) : current.error ? (
          <div className="flex items-center gap-3">
            <p role="alert" className="text-sm text-muted-foreground">Unable to load locations.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => { setState(null); setAttempt((value) => value + 1) }}>Retry</Button>
          </div>
        ) : !selected ? (
          <p className="text-sm text-muted-foreground">Add a location in Company settings to generate its kiosk link and QR code.</p>
        ) : (
          <LocationKioskTabs locations={current.locations} selected={selected.id} onSelect={setSelectedId} label="Location" labelledBy={`${id}-title`}>
            <QrShareRow url={url} filename={`${selected.id}-self-service-qr.png`} labels={{
              qrTitle: `Kiosk at ${selected.name}`, qrHeading: "Kiosk QR Code", scanHint: "Scan to order", download: "Download",
              linkHeading: "Kiosk Link", description: `This is the public kiosk URL for ${selected.name}. Customers can scan to order at this location. No account is required.`,
              copy: "Copy kiosk link", open: "Open kiosk", copied: "Kiosk link copied", copyFailed: "Failed to copy kiosk link",
            }} />
          </LocationKioskTabs>
        )}
      </SectionCard>
    </section>
  )
}