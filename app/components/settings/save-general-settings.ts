import { toast } from "sonner"
import { siteFormSchema, type SiteFormValues } from "./form-schema"

import { type SaveOptions, saveSiteWithSettings, shouldPreventRefresh } from "./save-settings-shared"

import { COMPANY_FIELDS, GENERAL_FIELDS, type SettingsField } from "./settings-card-fields"
import type { Site } from "../../context/site-types"

export const handleSaveGeneral = async (
  data: SiteFormValues, options: SaveOptions, fields: readonly SettingsField[] = GENERAL_FIELDS,
) => {
  const { currentSite, updateSite, updateSettings, refreshSites, setIsSaving } = options
  if (!currentSite) return false
  try {
    setIsSaving(true)
    if (fields.includes("name") && !data.name?.trim()) throw new Error("Site name is required")
    if (fields.includes("url")) {
      if (!data.url?.trim()) throw new Error("Site URL is required")
      if (!/^https?:\/\//.test(data.url) || !siteFormSchema.shape.url.safeParse(data.url).success) throw new Error("Site URL must be a valid URL starting with http:// or https://")
    }
    const sitePatch: Partial<Site> = {}
    if (fields.includes("name")) sitePatch.name = data.name
    if (fields.includes("url")) sitePatch.url = data.url
    if (fields.includes("description")) sitePatch.description = data.description || null
    if (fields.includes("logo_url")) sitePatch.logo_url = data.logo_url || null
    if (fields.includes("resource_urls")) {
      const resources = siteFormSchema.shape.resource_urls.safeParse(data.resource_urls)
      if (!resources.success) {
        throw new Error("Each web resource needs a name and an HTTP or HTTPS URL")
      }
      sitePatch.resource_urls = resources.data
    }
    const hasSite = Object.keys(sitePatch).length > 0
    const site = { ...sitePatch, id: currentSite.id }
    if (fields.includes("default_locale")) {
      const settings = {
        ...(currentSite.settings?.id ? { id: currentSite.settings.id } : {}),
        site_id: currentSite.id, default_locale: data.default_locale || "en",
      }
      if (hasSite) await saveSiteWithSettings(site, settings, options)
      else await updateSettings(site.id, settings)
    } else if (hasSite) await updateSite(site)
    else return false

    if (!shouldPreventRefresh()) await refreshSites()
    toast.success("Site information saved successfully")
    return true
  } catch (error) {
    console.error("Error saving general settings:", error)
    toast.error(error instanceof Error ? `Error: ${error.message}` : "Error saving site information")
    return false
  } finally {
    setIsSaving(false)
  }
}

export const handleSaveShop = async (data: SiteFormValues, options: SaveOptions) => {
  const { currentSite, updateSettings, refreshSites, setIsSaving } = options

  if (!currentSite) return

  try {
    setIsSaving(true)

    const shop = data.shop || {
      hero_title: "",
      hero_subtitle: "",
      hero_cta_label: "Shop Now",
      hero_cta_destination_type: "scroll",
      hero_cta_destination_value: "",
      hero_order_bar: false,
      hero_image_url: "",
      shipping_cost: null,
      free_shipping_threshold: null,
      delivery_time_min: null,
      delivery_time_max: null,
      return_policy_summary: "30-Day Returns",
      trust_badges: [],
      payment_methods: ['card', 'cash_on_pickup'],
      default_delivery_options: ['pickup', 'ship', 'dine_in'],
      bank_transfer: {}
    }

    const settingsUpdate = {
      ...(currentSite.settings?.id ? { id: currentSite.settings.id } : {}),
      site_id: currentSite.id,
      shop
    }

    await updateSettings(currentSite.id, settingsUpdate)

    if (!shouldPreventRefresh()) {
      await refreshSites()
    }

    toast.success("Marketplace settings saved successfully")
  } catch (error) {
    console.error("Error saving marketplace settings:", error)
    if (error instanceof Error) {
      toast.error(`Error: ${error.message}`)
    } else {
      toast.error("Error saving marketplace settings")
    }
  } finally {
    setIsSaving(false)
  }
}

export const handleSavePrinters = async (data: SiteFormValues, options: SaveOptions) => {
  const { currentSite, updateSettings, refreshSites, setIsSaving } = options
  if (!currentSite) return

  try {
    setIsSaving(true)
    const printers = data.printers || { devices: [] }
    const settingsUpdate = {
      ...(currentSite.settings?.id ? { id: currentSite.settings.id } : {}),
      site_id: currentSite.id,
      printers,
    }
    await updateSettings(currentSite.id, settingsUpdate)
    if (!shouldPreventRefresh()) {
      await refreshSites()
    }
    toast.success("Printer settings saved")
  } catch (error) {
    console.error("Error saving printer settings:", error)
    toast.error(error instanceof Error ? error.message : "Error saving printer settings")
  } finally {
    setIsSaving(false)
  }
}

export const handleSaveCompany = async (
  data: SiteFormValues, options: SaveOptions, fields: readonly SettingsField[] = COMPANY_FIELDS,
) => {
  const { currentSite, updateSettings, refreshSites, setIsSaving, t } = options
  if (!currentSite) return false
  try {
    setIsSaving(true)
    const owned = COMPANY_FIELDS.filter(field => fields.includes(field))
    if (!owned.length) return false
    await updateSettings(currentSite.id, {
      ...(currentSite.settings?.id ? { id: currentSite.settings.id } : {}),
      site_id: currentSite.id,
      ...Object.fromEntries(owned.map(field => [field, data[field]])),
      ...(owned.includes("legal_name") ? { legal_name: siteFormSchema.shape.legal_name.parse(data.legal_name) || null } : {}),
      ...(owned.includes("week_start") ? { week_start: siteFormSchema.shape.week_start.parse(data.week_start) } : {}),
    })
    if (!shouldPreventRefresh()) await refreshSites()
    toast.success(t?.("settings.company.toast.saved") || "Company information saved successfully")
    return true
  } catch (error) {
    console.error("Error saving company settings:", error)
    toast.error(error instanceof Error ? `Error: ${error.message}` : t?.("settings.company.toast.error") || "Error saving company information")
    return false
  } finally {
    setIsSaving(false)
  }
}
