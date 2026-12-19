"use client"

import { useForm, FormProvider } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { useMemo, useEffect, useState } from "react"
import { useSite } from "@/app/context/SiteContext"
import { AgentEmailSection } from "@/app/components/settings/AgentEmailSection"
import { WhatsAppSection } from "@/app/components/settings/WhatsAppSection"
import { SmtpEmailSection } from "@/app/components/settings/SmtpEmailSection"
import { siteFormSchema, type SiteFormValues } from "@/app/components/settings/form-schema"
import { adaptSiteToForm } from "@/app/components/settings/data-adapter"
import { handleSaveChannels } from "@/app/components/settings/save-handlers"
import Link from "next/link"

export function ChannelsSection() {
  const { currentSite, updateSite, updateSettings, refreshSites } = useSite()
  const [isSaving, setIsSaving] = useState(false)

  // Adapt site data to form values
  const adaptedSiteData = useMemo(() => {
    if (!currentSite) return null
    return adaptSiteToForm(currentSite)
  }, [currentSite])

  const form = useForm<SiteFormValues>({
    resolver: zodResolver(siteFormSchema),
    defaultValues: adaptedSiteData || {}
  })

  // Update form when adapted data changes
  useEffect(() => {
    if (adaptedSiteData) {
      form.reset(adaptedSiteData)
    }
  }, [adaptedSiteData, form])

  const onSaveChannels = async (data: SiteFormValues) => {
    if (!currentSite) return
    setIsSaving(true)
    try {
      await handleSaveChannels(data, {
        currentSite,
        updateSite,
        updateSettings,
        refreshSites,
        setIsSaving
      })
    } finally {
      setIsSaving(false)
    }
  }

  if (!currentSite) {
    return null
  }

  // These are project-wide defaults, not the per-agent licensed connection flow.
  if (currentSite.billing?.plan === "credits") {
    return (
      <div className="space-y-2 rounded-lg border p-5">
        <h2 className="font-semibold">Project channel defaults are not included</h2>
        <p className="text-sm text-muted-foreground">Web chat is included with Credits Monthly. To use email or WhatsApp, set up a licensed connection for the agent instead.</p>
        <Link className="text-sm underline" href="/agents">Manage agents</Link>
      </div>
    )
  }

  return (
    <FormProvider {...form}>
      <div className="space-y-6">
        <AgentEmailSection
          active={true}
          siteId={currentSite.id}
          onSave={onSaveChannels}
        />
        <SmtpEmailSection
          active={true}
          siteId={currentSite.id}
          onSave={onSaveChannels}
        />
        <WhatsAppSection
          active={true}
          siteId={currentSite.id}
          form={form}
          onSave={onSaveChannels as any}
        />
      </div>
    </FormProvider>
  )
}