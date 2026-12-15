"use client"

import { useEffect, useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"
import { useSimpleRefreshPrevention } from "@/app/hooks/use-prevent-refresh"
import { useSite } from "@/app/context/SiteContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { Tabs, TabsContent } from "@/app/components/ui/tabs"
import { ResponsiveTabsList } from "@/app/components/ui/responsive-tabs-list"
import { QuickNav, type QuickNavSection } from "@/app/components/ui/quick-nav"
import { ContextForm } from "@/app/components/settings/context-form"
import { BrandVisualReferencesCard } from "@/app/components/settings/BrandVisualReferencesCard"
import { readBrandReferences } from "@/lib/branding/visual-references"
import { adaptSiteToForm } from "@/app/components/settings/data-adapter"
import { handleSaveBranding, handleSaveMarketing, handleSaveCustomerJourney, handleSaveCopywriting } from "@/app/components/settings/save-handlers"
import { ContextFormSkeleton } from "./ContextFormSkeleton"
import { getContextTabs, isStrategyTab, strategyCards, strategyCardTitleKey } from "./context-navigation"
import { StrategySection } from "./strategy-section"

const sectionGroups: Record<string, QuickNavSection[]> = {
  branding: [
    { id: "brand-visual-references", title: "Visual References" },
    {
      id: "brand-essence",
      title: "Brand Pyramid",
      children: [
        { id: "brand-essence", title: "Brand Essence" },
        { id: "brand-personality", title: "Brand Personality" },
        { id: "brand-benefits", title: "Brand Benefits" },
        { id: "brand-attributes", title: "Brand Attributes" },
        { id: "brand-values", title: "Brand Values" },
        { id: "brand-promise", title: "Brand Promise" },
      ],
    },
    { id: "color-palette", title: "Color Palette" },
    { id: "typography", title: "Typography" },
    { id: "voice-tone", title: "Voice & Tone" },
    { id: "brand-guidelines", title: "Brand Guidelines" },
  ],
  marketing: [
    { id: "ai-focus-mode", title: "AI Focus Mode" },
    { id: "business-model", title: "Business Model" },
    { id: "marketing-budget", title: "Marketing Budget" },
    { id: "products", title: "Products" },
    { id: "services", title: "Services" },
    { id: "competitors", title: "Competitors" },
    { id: "marketing-channels", title: "Marketing Channels" },
  ],
  "customer-journey": [{
    id: "journey-awareness",
    title: "Customer Journey",
    children: [
      { id: "journey-awareness", title: "Awareness" },
      { id: "journey-consideration", title: "Consideration" },
      { id: "journey-decision", title: "Decision" },
      { id: "journey-purchase", title: "Purchase" },
      { id: "journey-retention", title: "Retention" },
      { id: "journey-referral", title: "Referral" },
    ],
  }],
}

export default function ContextPage() {
  const searchParams = useSearchParams()
  const { currentSite, updateSite, updateSettings, refreshSites, isLoading } = useSite()
  const { t } = useLocalization()
  const [, setIsSaving] = useState(false)
  const [copywritingItems, setCopywritingItems] = useState<QuickNavSection[]>([])
  const tabs = useMemo(() => getContextTabs(t), [t])
  const activeTab = tabs.find(({ value }) => value === searchParams.get("tab"))?.value ?? "branding"

  useSimpleRefreshPrevention()

  useEffect(() => {
    const handleUpdate = (event: Event) => setCopywritingItems((event as CustomEvent<QuickNavSection[]>).detail)
    window.addEventListener("copywritingUpdated", handleUpdate)
    return () => window.removeEventListener("copywritingUpdated", handleUpdate)
  }, [])

  const initialData = useMemo(() => currentSite ? adaptSiteToForm(currentSite) : undefined, [currentSite])
  const references = currentSite?.settings?.branding?.visual_references
  const visualReferences = useMemo(() => readBrandReferences(references), [references])
  const sections = useMemo(() => {
    if (isStrategyTab(activeTab)) {
      return strategyCards[activeTab].map(({ id, field, title }) => ({ id, title: t(strategyCardTitleKey(field)) || title }))
    }
    if (activeTab === "copywriting") {
      return [{ id: "copywriting-collection", title: t("settings.nav.copySequences") || "Copy Sequences", children: copywritingItems }]
    }
    return sectionGroups[activeTab] ?? []
  }, [activeTab, copywritingItems, t])

  function selectTab(tab: string) {
    if (tab === activeTab) return
    const params = new URLSearchParams(searchParams.toString())
    params.set("tab", tab)
    window.history.pushState(null, "", `?${params.toString()}`)
  }

  if (!isLoading && !currentSite) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <p className="text-muted-foreground">{t("context.empty.noSite") || "No site selected"}</p>
      </div>
    )
  }

  const saveOptions = currentSite && { currentSite, updateSite, updateSettings, refreshSites, setIsSaving, t }

  return (
    <Tabs value={activeTab} onValueChange={selectTab} className="min-w-0 flex-1">
      <StickyHeader>
        <div className="flex min-w-0 w-full items-center px-4 md:px-16">
          <ResponsiveTabsList
            tabs={tabs}
            activeTab={activeTab}
            onTabChange={selectTab}
            className="h-8 p-0.5 bg-muted/30 rounded-full"
            triggerClassName="text-xs !px-2"
            aria-label={t("layout.nav.context.title") || "Project Context"}
            overflowLabel={t("moreOptions") || "More options"}
          />
        </div>
      </StickyHeader>
      <TabsContent value={activeTab} className="mt-0 py-8 pb-16">
        <div className="mx-auto flex max-w-[1200px] justify-center gap-8">
          <div className="min-w-0 flex-1 max-w-[880px] px-4 md:px-16">
            {isLoading || !saveOptions ? (
              <div role="status" aria-label={t("common.loading") || "Loading..."} aria-busy="true">
                <ContextFormSkeleton tab={activeTab} />
              </div>
            ) : (
              <>
                <div hidden={activeTab !== "branding"} className="mb-4">
                  <BrandVisualReferencesCard
                    key={saveOptions.currentSite.id}
                    siteId={saveOptions.currentSite.id}
                    value={visualReferences}
                    onSave={visual_references => updateSettings(saveOptions.currentSite.id, { branding: { visual_references } })}
                  />
                </div>
                <div hidden={isStrategyTab(activeTab)}>
                  <ContextForm
                    key={saveOptions.currentSite.id}
                    id="context-form"
                    initialData={initialData}
                    onSaveBranding={data => handleSaveBranding(data, saveOptions)}
                    onSaveMarketing={data => handleSaveMarketing(data, saveOptions)}
                    onSaveCustomerJourney={data => handleSaveCustomerJourney(data, saveOptions)}
                    onSaveCopywriting={data => handleSaveCopywriting(data, saveOptions)}
                    activeSegment={activeTab}
                    siteId={saveOptions.currentSite.id}
                  />
                </div>
                <StrategySection
                  key={saveOptions.currentSite.id}
                  tab={activeTab}
                  initialData={initialData}
                  onSave={patch => updateSettings(saveOptions.currentSite.id, patch)}
                />
              </>
            )}
          </div>
          {!isLoading && <QuickNav sections={sections} />}
        </div>
      </TabsContent>
    </Tabs>
  )
}