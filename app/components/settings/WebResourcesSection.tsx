"use client"

import { saveCardFields, type SettingsCardSave, useDirtyCard } from "./settings-card-fields"

import { useSite } from "@/app/context/SiteContext"
import { useFormContext } from "react-hook-form"
import {
  SectionCard,
  SectionCardHeader,
  SectionCardTitle,
  SectionCardContent,
  SectionCardFooter,
} from "@/app/components/ui/section-card"
import { Button } from "../ui/button"
import { FormField, FormItem, FormControl, FormMessage } from "../ui/form"
import { Input } from "../ui/input"
import { type SiteFormValues } from "./form-schema"
import { useState } from "react"
import { PlusCircle, Trash2 } from "../ui/icons"

interface WebResourcesSectionProps {
  active: boolean
  onSave?: SettingsCardSave
}

export function WebResourcesSection({ active, onSave }: WebResourcesSectionProps) {
  const form = useFormContext<SiteFormValues>()
  const dirty = useDirtyCard(form, ["resource_urls"])
  const [savingCard, setSavingCard] = useState<string | null>(null)
  const { currentSite } = useSite()
  const resourcesReady = !!currentSite && (currentSite.id.startsWith("demo-") || Array.isArray(currentSite.resource_urls))
  const resourceList = form.watch("resource_urls") || []

  const handleSave = async (id: string) => {
    if (!onSave) return
    setSavingCard(id)
    try {
      await saveCardFields(form, ["resource_urls"], onSave)
    } catch (error) {
      console.error("Error saving web resources:", error)
    } finally {
      setSavingCard(null)
    }
  }

  // Add resource entry
  const addResource = () => {
    const newResources = [{ key: "", url: "" }, ...resourceList]
    form.setValue("resource_urls", newResources, { shouldDirty: true })
  }

  // Remove resource entry
  const removeResource = (index: number) => {
    const newResources = resourceList.filter((_, i) => i !== index)
    form.setValue("resource_urls", newResources, { shouldDirty: true })
  }

  if (!active) return null

  return (
    <SectionCard id="web-resources">
      <SectionCardHeader>
        <div className="flex items-center justify-between">
          <div>
            <SectionCardTitle>Web Resources</SectionCardTitle>
            <p className="text-sm text-muted-foreground mt-1">
              Add important web resources, documentation, or links related to your site
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={!resourcesReady}
            onClick={addResource}
          >
            <PlusCircle className="mr-2 h-4 w-4" />
            Add Resource
          </Button>
        </div>
      </SectionCardHeader>
      <SectionCardContent className="space-y-4">
        {!resourcesReady && <p role="status">Web resources must finish loading before they can be edited. Reload Settings to retry.</p>}
        {resourceList.map((_, index) => (
          <div key={index} className="flex items-center space-x-2">
            <FormField
              control={form.control}
              name={`resource_urls.${index}.key`}
              render={({ field }) => (
                <FormItem className="flex-1">
                  <FormControl>
                    <Input
                      className="h-12 text-base"
                      placeholder="Resource name"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name={`resource_urls.${index}.url`}
              render={({ field }) => (
                <FormItem className="flex-1">
                  <FormControl>
                    <Input
                      className="h-12 text-base"
                      placeholder="https://example.com/resource"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button
              size="icon"
              variant="ghost"
              type="button"
              onClick={() => removeResource(index)}
            >
              <Trash2 className="h-5 w-5" />
            </Button>
          </div>
        ))}
      </SectionCardContent>
      <SectionCardFooter>
        <Button type="button" variant="outline" size="sm"
          onClick={() => handleSave('web-resources')}
          disabled={!resourcesReady || savingCard === 'web-resources' || !dirty}
        >
          {savingCard === 'web-resources' ? "Saving..." : "Save"}
        </Button>
      </SectionCardFooter>
    </SectionCard>
  )
}
