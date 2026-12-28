"use client"

import { useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import useSWR from "swr"
import { useSite } from "@/app/context/SiteContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import { useOptionalScreenAccess } from "@/app/context/ScreenAccessContext"
import { NavigationLink } from "@/app/components/navigation/NavigationLink"
import { PrinterSyncBadge } from "@/app/components/printer/PrinterSyncBadge"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { MobileFiltersDrawer, FilterContainer, FilterSection } from "@/app/components/ui/mobile-filters-drawer"
import { Button } from "@/app/components/ui/button"
import { SearchInput } from "@/app/components/ui/search-input"
import { Select, SelectContent, SelectIconTrigger, SelectItem } from "@/app/components/ui/select"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import { DatabaseIcon, MapPin, Building } from "@/app/components/ui/icons"
import { usePreviewHandoff } from "@/app/workspace-preview/preview-handoff"
import { listLocations } from "./actions"
import { CreateInventoryStockDialog } from "./components/CreateInventoryStockDialog"
import { InventoryLevelsTab } from "./components/InventoryLevelsTab"

export default function InventoryPage() {
  const searchParams = useSearchParams()
  const { currentSite } = useSite()
  const { t } = useLocalization()
  const access = useOptionalScreenAccess()
  const [sortBy, setSortBy] = useState(searchParams.get("sort") === "oldest" ? "oldest" : "updated_at")
  const [page, setPage] = useState(1)
  const [q, setQ] = useState("")
  const [selectedLocation, setSelectedLocation] = useState("all")
  usePreviewHandoff("inventory", !q && selectedLocation === "all" && page === 1 && sortBy === "updated_at")

  const { data } = useSWR(currentSite?.id ? ["locations", currentSite.id] : null, () => listLocations(currentSite!.id))
  const locations = data?.data ?? []
  const companyLabel = `${t("settings.tabs.company")} · ${t("settings.nav.officeLocations")}`

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("breadcrumb:update", {
      detail: { title: t("layout.sidebar.inventory") || "Inventory" },
    }))
  }, [t])

  useEffect(() => {
    const handleReload = () => setPage(1)
    window.addEventListener("inventory:reload", handleReload)
    return () => window.removeEventListener("inventory:reload", handleReload)
  }, [])

  const search = (mobile: boolean) => (
    <SearchInput placeholder={t("pos.searchCatalog")} value={q} alwaysExpanded={mobile}
      onChange={event => { setQ(event.target.value); setPage(1) }}
      containerClassName={mobile ? "w-full" : "w-64"} />
  )

  return (
    <div className="flex-1 flex flex-col min-h-[calc(100vh-var(--topbar-height,64px))] bg-muted/30">
      <StickyHeader>
        <MobileFiltersDrawer triggerText={t("common.search")}
          actions={access?.canAccessNavKey("company") && (
            // Exclude this icon link from Safari's full-width Settings row styles.
            <Button variant="ghost" size="icon" className="sidebar-menu-item-link" asChild>
              <NavigationLink href="/settings?tab=company#office-locations" title={companyLabel} aria-label={companyLabel}>
                <Building className="h-4 w-4" aria-hidden />
              </NavigationLink>
            </Button>
          )}
          controls={<>
            <SortDropdown sortBy={sortBy} setSortBy={value => { setSortBy(value); setPage(1) }} options={[
              { value: "updated_at", label: "Recently updated" },
              { value: "oldest", label: "Least recently updated" },
            ]} />
            <Select value={selectedLocation} onValueChange={value => { setSelectedLocation(value); setPage(1) }}>
              <SelectIconTrigger label={t("common.location")} tooltipLabel={locations.find(loc => loc.id === selectedLocation)?.name || t("common.allLocations")}>
                <MapPin className="h-4 w-4" aria-hidden />
              </SelectIconTrigger>
              <SelectContent>
                <SelectItem value="all">{t("common.allLocations")}</SelectItem>
                {locations.map(loc => <SelectItem key={loc.id} value={loc.id}>{loc.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <PrinterSyncBadge module="inventory" />
          </>}
        >
          <FilterContainer centerActions>
            <FilterSection zone="tabs" desktopOnly>
              <h2 className="flex items-center gap-1.5 text-sm font-medium"><DatabaseIcon className="h-4 w-4" aria-hidden />{t("stockLevels")}</h2>
            </FilterSection>
            <FilterSection zone="search" mobileOnly>{search(true)}</FilterSection>
            <FilterSection zone="search" desktopOnly>{search(false)}</FilterSection>
          </FilterContainer>
        </MobileFiltersDrawer>
      </StickyHeader>
      <div className="flex-1 p-4 md:p-6 overflow-auto">
        <InventoryLevelsTab siteId={currentSite?.id} locations={locations} page={page} setPage={setPage}
          pageSize={50} q={q} selectedLocation={selectedLocation} sort={sortBy} />
      </div>
      <CreateInventoryStockDialog />
    </div>
  )
}