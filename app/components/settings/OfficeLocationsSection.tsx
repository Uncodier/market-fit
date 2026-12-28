"use client"

import { useState, useCallback, useEffect } from "react"
import { Input } from "../ui/input"
import { Button } from "../ui/button"
import { PlusCircle, Trash2, ChevronDown, ChevronRight, Home } from "../ui/icons"
import {
  SectionCard,
  SectionCardHeader,
  SectionCardTitle,
  SectionCardDescription,
  SectionCardContent,
  SectionCardFooter,
  snapshotsDiffer,
} from "@/app/components/ui/section-card"
import type { Location } from "@/app/types"
import type { SettingsCardSave } from "./settings-card-fields"
import { listLocations, upsertLocation, deleteLocation } from "@/app/inventory/actions"
import { useSite } from "@/app/context/SiteContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import { toast } from "sonner"
import { LocationSelfServiceShare } from "./LocationSelfServiceShare"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "../ui/alert-dialog"

interface OfficeLocationsSectionProps {
  onSave?: SettingsCardSave
}

// Helper function to ensure proper location structure
const normalizeLocation = (location: Partial<Location>) => ({
  id: location.id,
  name: location.name || "",
  address: location.address || "",
  city: location.city || "",
  state: location.state || "",
  zip: location.zip || "",
  country: location.country || "",
})

export function OfficeLocationsSection({}: OfficeLocationsSectionProps) {
  const { t } = useLocalization()
  const { currentSite } = useSite()
  const [locationsList, setLocationsList] = useState<ReturnType<typeof normalizeLocation>[]>([])
  const [savedLocations, setSavedLocations] = useState<(ReturnType<typeof normalizeLocation> | undefined)[]>([])
  const [expandedLocations, setExpandedLocations] = useState<Set<number>>(new Set())
  const [isSavingLocation, setIsSavingLocation] = useState<number | null>(null)

  // The Company form can mount after the router tries to follow the inventory link.
  useEffect(() => {
    if (window.location.hash === "#office-locations") {
      document.getElementById("office-locations")?.scrollIntoView?.({ block: "start" })
    }
  }, [])
  
  // Load locations from db
  useEffect(() => {
    async function load() {
      if (!currentSite?.id) return;
      const res = await listLocations(currentSite.id);
      if (res.data) {
        const next = res.data.map(normalizeLocation)
        setLocationsList(next)
        setSavedLocations(next)
      }
    }
    load();
  }, [currentSite?.id]);

  // Emit locations update event whenever list changes
  useEffect(() => {
    const locationsData = locationsList.map((location, index) => ({
      id: `office-location-${index}`,
      title: location.name || t("settings.company.locations.new"),
    }));

    window.dispatchEvent(new CustomEvent('officeLocationsUpdated', {
      detail: locationsData
    }));
  }, [locationsList, t]);

  // Toggle location expansion
  const toggleLocationExpansion = useCallback((index: number) => {
    const newExpanded = new Set(expandedLocations)
    if (newExpanded.has(index)) {
      newExpanded.delete(index)
    } else {
      newExpanded.add(index)
    }
    setExpandedLocations(newExpanded)
  }, [expandedLocations])

  // Add location
  const addLocation = useCallback(() => {
    const newLocation = normalizeLocation({ name: "" })
    const newLocations = [newLocation, ...locationsList]
    setLocationsList(newLocations)
    setSavedLocations(previous => [undefined, ...previous])
    // Auto-expand the new location (now at index 0)
    setExpandedLocations(new Set([0, ...Array.from(expandedLocations).map(i => i + 1)]))
  }, [locationsList, expandedLocations])

  // Remove location
  const removeLocation = useCallback(async (index: number) => {
    const locationToRemove = locationsList[index];
    
    // If it has an ID, it's saved in the database
    if (locationToRemove?.id && currentSite?.id) {
      const res = await deleteLocation(locationToRemove.id, currentSite.id);
      if (res.error) {
        toast.error(res.error);
        return; // Don't remove from UI if db deletion failed
      }
      toast.success(t("settings.company.locations.toast.removed"));
    }

    const newLocations = locationsList.filter((_, i) => i !== index)
    setLocationsList(newLocations)
    setSavedLocations(previous => previous.filter((_, i) => i !== index))
    
    // Update expanded indices
    const newExpanded = new Set<number>()
    expandedLocations.forEach(expandedIndex => {
      if (expandedIndex < index) {
        newExpanded.add(expandedIndex)
      } else if (expandedIndex > index) {
        newExpanded.add(expandedIndex - 1)
      }
    })
    setExpandedLocations(newExpanded)
  }, [locationsList, expandedLocations, currentSite, t])
  
  // Handle location field update
  const handleLocationUpdate = useCallback((index: number, field: string, value: string) => {
    const newLocations = [...locationsList]
    newLocations[index] = {
      ...newLocations[index],
      [field]: value
    }
    setLocationsList(newLocations)
  }, [locationsList])

  // Save individual location
  const handleSaveLocation = async (index: number) => {
    setIsSavingLocation(index)
    try {
      if (!currentSite?.id) return;
      const loc = locationsList[index]
      const payload = {
        id: loc.id,
        site_id: currentSite.id,
        name: loc.name,
        address: loc.address,
        city: loc.city,
        state: loc.state,
        zip: loc.zip,
        country: loc.country,
        is_active: true
      }
      
      const res = await upsertLocation(payload)
      if (res.error) {
        toast.error(res.error)
      } else if (res.data) {
        toast.success(t("settings.company.locations.toast.saved"))
        const confirmed = normalizeLocation(res.data)
        setLocationsList(previous => previous.map((item, i) => i !== index ? item :
          (item === loc ? confirmed : { ...item, id: confirmed.id })))
        setSavedLocations(previous => previous.map((item, i) => i === index ? confirmed : item))
      }
    } catch (error) {
      console.error("Error saving location:", error)
      toast.error(t("settings.company.locations.toast.error"))
    } finally {
      setIsSavingLocation(null)
    }
  }

  return (
    <div id="office-locations" className="space-y-4">
      {/* Header Section */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold">{t("settings.company.locations.title")}</h2>
          <p className="text-sm text-muted-foreground mt-1">
            {t("settings.company.locations.description")}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isSavingLocation !== null}
          onClick={addLocation}
        >
          <PlusCircle className="mr-2 h-4 w-4" />
          {t("settings.company.locations.add")}
        </Button>
      </div>

      {/* Location Cards */}
      {locationsList.map((location, index) => {
        const isExpanded = expandedLocations.has(index)
        
        return (
          <SectionCard key={index} id={`office-location-${index}`}>
            <SectionCardHeader
              className="cursor-pointer hover:bg-muted/40"
              onClick={() => toggleLocationExpansion(index)}
            >
              <div className="flex items-center justify-between w-full gap-3">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <Home className="h-4 w-4 text-muted-foreground" />
                  <div className="flex-1 min-w-0">
                    <SectionCardTitle className="truncate">
                      {location.name || t("settings.company.locations.new")}
                    </SectionCardTitle>
                    {(location.city || location.state || location.country) && (
                      <SectionCardDescription className="truncate mt-1">
                        {[location.city, location.state, location.country].filter(Boolean).join(', ')}
                      </SectionCardDescription>
                    )}
                  </div>
                </div>
                {isExpanded ? (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                )}
              </div>
            </SectionCardHeader>

            {/* Collapsible Content */}
            {isExpanded && (
              <>
              <SectionCardContent className="border-t border-border/70 pt-4">
                {(["name", "address", "city", "state", "zip", "country"] as const).map(field => (
                  <Input
                    key={field}
                    aria-label={t(`settings.company.locations.placeholder.${field}`)}
                    placeholder={t(`settings.company.locations.placeholder.${field}`)}
                    value={location[field] || ""}
                    onChange={event => handleLocationUpdate(index, field, event.target.value)}
                    className="bg-background"
                  />
                ))}
                <LocationSelfServiceShare locationId={location.id} locationName={location.name || "New location"} />
              </SectionCardContent>
              <SectionCardFooter
                dirty={snapshotsDiffer(location, savedLocations[index])}
                saving={isSavingLocation === index}
                saveDisabled={isSavingLocation !== null || !snapshotsDiffer(location, savedLocations[index])}
                onSave={() => handleSaveLocation(index)}
                saveLabel={t("settings.company.locations.save")}
                savingLabel={t("settings.company.common.saving")}
              >
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      type="button"
                      disabled={isSavingLocation !== null}
                      variant="outline"
                      size="sm"
                      className="text-destructive hover:text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      {t("settings.company.locations.remove")}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("settings.company.locations.remove")}</AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("settings.company.locations.removeConfirm")}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("settings.company.common.cancel")}</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => removeLocation(index)}
                        className="!bg-destructive hover:!bg-destructive/90 !text-destructive-foreground"
                      >
                        {t("settings.company.locations.remove")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </SectionCardFooter>
              </>
            )}
          </SectionCard>
        )
      })}
    </div>
  )
}
