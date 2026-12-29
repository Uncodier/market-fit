"use client"

import React, { useState, useEffect } from "react"
import { useLocalization } from "@/app/context/LocalizationContext"
import { useSite } from "@/app/context/SiteContext"
import { useOptionalPermissions } from "@/app/context/PermissionContext"
import { useRouter } from "next/navigation"
import { getCatalogItem, upsertCatalogItem, deleteCatalogItem, unarchiveCatalogItem, listCatalogCategories, updateCatalogAvailability } from "../actions"
import { updateCatalogDetail, type CatalogDetailPatch } from "../detail-actions"
import { CatalogItem, CatalogCategory } from "@/app/types"
import type { TabItem } from "@/app/components/ui/responsive-tabs-list"
import { Tabs, TabsContent } from "@/app/components/ui/tabs"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/app/components/ui/alert-dialog"
import { toast } from "sonner"
import type { RelationSelectValue } from "@/app/components/ui/relation-select"
import CatalogDetailLoading from "./loading"
import { CatalogItemHeader } from "../components/CatalogItemHeader"
import { CatalogItemAside } from "../components/CatalogItemAside"
import { CatalogItemProperties } from "../components/CatalogItemProperties"
import { CatalogItemAttributes } from "../components/CatalogItemAttributes"
import { groupChanged, groupChanges, type DetailGroup, type GroupControls } from "../components/CatalogDetailGroup"
import { resolveRelationId } from "@/app/commerce/resolve-relation"
import { PlanItemsTab } from "../components/PlanItemsTab"
import { PassRedeemableItemsTab } from "../components/PassRedeemableItemsTab"
import { ProductTaxesCard } from "../components/ProductTaxesCard"
import { ProductDeliveryOptionsCard } from "../components/ProductDeliveryOptionsCard"
import { ProductDownloadableFilesCard } from "../components/ProductDownloadableFilesCard"
import { CatalogItemDetailsMarketingCard } from "../components/CatalogItemDetailsMarketingCard"
import { VariantsCard } from "../components/VariantsCard"
import { CatalogItemPricingSection } from "../components/CatalogItemPricingSection"
import { MarketplaceTab } from "../components/MarketplaceTab"
import { ChannelsTab } from "../components/ChannelsTab"
import { ModifiersTab } from "../components/ModifiersTab"
import { StorefrontDisplayCard } from "../components/StorefrontDisplayCard"
import { ProcurementTab } from "../procurement/ProcurementTab"
import { CatalogItemAvailabilityCard, type AvailabilityPatch } from "../components/CatalogItemAvailabilityCard"
import { ProductInventoryCard } from "../components/ProductInventoryCard"
import { CatalogSalesTab } from "../components/CatalogSalesTab"

export default function CatalogItemDetail(props: { params: Promise<{ id: string }> }) {
  const params = React.use(props.params)
  const { currentSite } = useSite()
  return <ItemEditor key={`${currentSite?.id}:${params.id}`} id={params.id} />
}

function ItemEditor({ id }: { id: string }) {
  const { t } = useLocalization()
  const { currentSite } = useSite()
  const siteId = currentSite?.id
  const permissions = useOptionalPermissions()
  const router = useRouter()
  const [item, setItem] = useState<CatalogItem | null>(null)
  const [categories, setCategories] = useState<CatalogCategory[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [showArchiveDialog, setShowArchiveDialog] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [unarchiving, setUnarchiving] = useState(false)
  const busy = saving || archiving || unarchiving || !currentSite || !!permissions?.capabilitiesPending ||
    !!permissions?.verificationIssue || permissions?.can(id === "new" ? "insert" : "update") === false
  const [categoryValue, setCategoryValue] = useState<RelationSelectValue>(null)
  const [formData, setFormData] = useState<Partial<CatalogItem>>({
    is_pos_available: true,
    is_shop_listed: true,
    is_marketplace_listed: false,
    is_recurring: false,
    is_reservation: false,
    is_dynamic_price: false,
  })
  const [groupDrafts, setGroupDrafts] = useState<Partial<Record<DetailGroup, Partial<CatalogItem>>>>({})

  const [activeTab, setActiveTab] = useState("channels")
  
  useEffect(() => {
    async function load() {
      if (siteId) {
        const { data: cats } = await listCatalogCategories(siteId)
        if (cats) setCategories(cats as CatalogCategory[])
      }

      if (id === 'new') {
        setLoading(false)
        return
      }

      const { data, error } = await getCatalogItem(id)
      if (error || !data || data.site_id !== siteId) {
        toast.error("Failed to load item")
      } else if (data) {
        setItem(data)
        setFormData(data)
        if (data.category_id) {
          setCategoryValue({ mode: "existing", id: data.category_id, label: data.category?.name || "Unknown Category" })
        }
      }
      setLoading(false)
    }
    if (siteId) void load()
  }, [id, siteId])

  const displayCategoryValue = categoryValue?.mode === "existing" && categoryValue.label === "Unknown Category"
    ? { ...categoryValue, label: categories.find(category => category.id === categoryValue.id)?.name || categoryValue.label }
    : categoryValue

  const saveDetail = async (patch: CatalogDetailPatch, category?: RelationSelectValue) => {
    if (!currentSite || !item || busy) throw new Error("Item not ready")
    setSaving(true)
    try {
      if (category !== undefined) {
        const resolved = await resolveRelationId("catalog_category", category, currentSite.id)
        if (resolved.error || (category && !resolved.id)) throw new Error("Category not available")
        patch = { category_id: resolved.id }
      }
      const result = await updateCatalogDetail(currentSite.id, item.id, patch)
      if (!result.data) throw new Error(result.error)
      if (category !== undefined) {
        setCategoryValue(category && patch.category_id ? { mode: "existing", id: patch.category_id, label: category.label } : null)
      }
      // The UI represents cleared optional database columns as undefined.
      const changes = Object.fromEntries(Object.entries(result.data).map(([key, value]) => [key, value ?? undefined]))
      setItem(saved => saved && ({ ...saved, ...changes }))
      setFormData(draft => ({ ...draft, ...changes }))
      toast.success("Saved successfully")
    } finally {
      setSaving(false)
    }
  }

  const saveAvailability = async (patch: AvailabilityPatch) => {
    if (!currentSite || !item || busy) throw new Error("Item not ready")
    setSaving(true)
    try {
      const result = await updateCatalogAvailability(currentSite.id, item.id, patch)
      if (!result.data && !result.parentSaved) throw new Error(result.error)
      setItem(saved => saved && ({ ...saved, ...patch }))
      setFormData(draft => ({ ...draft, ...patch }))
      if (result.parentSaved) toast.warning(result.error)
      else toast.success("Saved successfully")
    } finally {
      setSaving(false)
    }
  }

  const groupEditor = (group: DetailGroup) => {
    if (!item) return { formData, setFormData }
    const draft = groupDrafts[group]
    const details = draft ? { ...item, ...groupChanges(group, draft, item) } : item
    const reset = () => setGroupDrafts(current => ({ ...current, [group]: undefined }))
    const controls: GroupControls = {
      dirty: groupChanged(group, item, details),
      saving: busy,
      onCancel: reset,
      onSave: async () => {
        if (busy || !currentSite) return
        setSaving(true)
        try {
          const patch = groupChanges(group, details, item)
          const { data, error } = await upsertCatalogItem({ id: item.id, site_id: currentSite.id, ...patch })
          if (error || !data) throw new Error(error || "Could not save changes")
          setItem(saved => saved && ({ ...saved, ...patch, updated_at: data.updated_at }))
          setFormData(draft => ({ ...draft, ...groupChanges(group, details, draft) }))
          reset()
          toast.success("Saved successfully")
        } catch {
          toast.error("Could not save changes")
        } finally {
          setSaving(false)
        }
      },
    }
    return {
      controls, formData: details,
      setFormData: (next: React.SetStateAction<Partial<CatalogItem>>) => {
        const value = typeof next === "function" ? next(details) : next
        setGroupDrafts(current => ({ ...current, [group]: groupChanges(group, value, {}) }))
      },
    }
  }

  const handleSave = async () => {
    if (!currentSite || busy) return
    setSaving(true)

    try {
      const { id: resolvedCategoryId, error: catError } = await resolveRelationId("catalog_category", categoryValue, currentSite.id)
      if (catError) throw new Error(`Category error: ${catError}`)

      const catalogFields = { ...formData } as Partial<CatalogItem> & { procurement_enabled?: boolean }
      delete catalogFields.procurement_enabled
      // Channel switches save independently. Other forms must not overwrite them.
      if (item) {
        delete catalogFields.is_shop_listed
        delete catalogFields.is_marketplace_listed
        delete catalogFields.is_pos_available
      }
      const { data, error } = await upsertCatalogItem({
        ...catalogFields,
        category_id: resolvedCategoryId || undefined,
        site_id: currentSite.id,
        id: item?.id
      })
      
      if (error) {
        toast.error(error)
      } else {
        toast.success("Saved successfully")
        if (!item && data) {
          router.replace(`/catalog/${data.id}`)
        } else if (data) {
          const saved = { ...data, parent: item?.parent }
          setItem(saved)
          setFormData(saved)
        }
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to save")
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!currentSite || !item || busy) return
    setArchiving(true)
    const { error } = await deleteCatalogItem(currentSite.id, item.id)
    if (error) {
      toast.error(error)
      setArchiving(false)
    } else {
      toast.success("Item archived")
      setShowArchiveDialog(false)
      router.push("/catalog")
    }
  }

  const handleUnarchive = async () => {
    if (!currentSite || !item || busy) return
    setUnarchiving(true)
    const { error } = await unarchiveCatalogItem(currentSite.id, item.id)
    if (error) {
      toast.error(error)
      setUnarchiving(false)
    } else {
      toast.success("Item restored")
      setItem({ ...item, status: 'active' })
      setFormData({ ...formData, status: 'active' })
      setUnarchiving(false)
    }
  }

  // Trigger breadcrumb update
  useEffect(() => {
    if (item) {
      const event = new CustomEvent('breadcrumb:update', {
        detail: {
          title: item.name,
          parent: {
            title: t('layout.sidebar.catalog') || 'Catalog',
            path: '/catalog'
          }
        }
      });
      window.dispatchEvent(event);
    }
  }, [item, t]);

  const catalogTabs: TabItem[] = [
    { value: "channels", label: t('catalog.tabs.channels') || 'Channels' },
    { value: "inventory", label: t('catalog.tabs.inventory') || 'Inventory' },
    { value: "variants", label: t('catalog.tabs.variants') || 'Variants' },
    ...(item && formData.is_purchasable !== false ? [{ value: "modifiers", label: t('catalog.tabs.modifiers') || 'Modifiers' }] : []),
    { value: "delivery", label: t('catalog.tabs.delivery') || 'Delivery' },
    ...(item ? [{ value: "marketplace", label: t('catalog.tabs.marketplace') || 'Marketplace' }] : []),
    { value: "procurement", label: "Procurement" },
    ...(formData.is_recurring ? [{ value: "plan_items", label: t('catalog.tabs.planItems') || 'Plan Items' }] : []),
    ...(formData.kind === 'digital_asset' && formData.digital_subtype === 'pass' ? [{ value: "pass_items", label: t('catalog.tabs.passItems') || 'Pass Services' }] : []),
  ];

  if (loading) return <CatalogDetailLoading />
  if (!item && id !== "new") return <p role="alert" className="p-8">Could not load catalog item.</p>

  const selectedTab = catalogTabs.some(tab => tab.value === activeTab) ? activeTab : "channels"
  const editor = { formData, setFormData, handleSave, saving: busy }
  const pricing = <CatalogItemPricingSection item={item} saveDetail={saveDetail} handleSave={handleSave} saving={busy} {...groupEditor("pricing")} />
  const availability = <CatalogItemAvailabilityCard saveAvailability={saveAvailability} {...editor} />
  const storefront = <StorefrontDisplayCard {...groupEditor("storefront")} />

  return (
    <div className="min-w-0 flex-1">
      <Tabs value={selectedTab} onValueChange={setActiveTab}>
        <CatalogItemHeader
          item={item} formData={formData} category={displayCategoryValue?.label}
          tabs={catalogTabs} activeTab={selectedTab} onTabChange={setActiveTab}
          busy={busy} saving={saving} onRename={name => saveDetail({ name })}
          onSave={handleSave} onArchive={() => setShowArchiveDialog(true)} onRestore={handleUnarchive}
        />
        <div className="px-4 py-5 lg:px-8">
          <div className="flex flex-col border-t border-border/50 lg:flex-row">
            {item ? (
              <CatalogItemProperties item={item} busy={busy} categories={categories} category={displayCategoryValue}
                availability={<>{availability}{storefront}</>}
                attributes={<CatalogItemAttributes item={item} {...groupEditor("attributes")} />}
                pricing={<>{pricing}<ProductTaxesCard catalogItemId={item.id} /></>}
                marketing={<CatalogItemDetailsMarketingCard {...groupEditor("marketing")} />}
                saveCategory={value => saveDetail({}, value)} save={saveDetail} />
            ) : (
              <CatalogItemAside formData={formData} setFormData={setFormData} categories={categories}
                category={displayCategoryValue} onCategoryChange={setCategoryValue} />
            )}
            <div className="w-full min-w-0 pt-5 lg:order-first lg:flex-1 lg:pr-8">
              <TabsContent value="channels" forceMount hidden={selectedTab !== "channels"} className="mt-0 space-y-6">
                <ChannelsTab item={item} saveDetail={saveDetail} {...editor} />
                {!item && <>{pricing}{availability}{storefront}</>}
                {item && currentSite && <CatalogSalesTab catalogItemId={item.id} siteId={currentSite.id} />}
              </TabsContent>
              <TabsContent value="variants" className="mt-0">
                {item && <VariantsCard item={item} onUpdate={updated => {
                  setItem({ ...item, ...updated })
                  // The variant editor can return the full saved row. Keep unsaved sidebar edits.
                  setFormData(draft => ({
                    ...draft,
                    is_purchasable: updated.is_purchasable ?? draft.is_purchasable,
                    metadata: { ...draft.metadata, variant_axes: updated.metadata?.variant_axes },
                  }))
                }} />}
              </TabsContent>
              {item && formData.is_purchasable !== false && (
                <TabsContent value="modifiers" className="mt-0">
                  <ModifiersTab catalogItemId={item.id} />
                </TabsContent>
              )}
              <TabsContent value="delivery" className="mt-0 space-y-6">
                {item && <ProductDeliveryOptionsCard {...editor} />}
                {item && <ProductDownloadableFilesCard item={item} />}
              </TabsContent>
              <TabsContent value="marketplace" className="mt-0">
                <MarketplaceTab item={item} {...editor} />
              </TabsContent>
              {formData.is_recurring && (
                <TabsContent value="plan_items" className="mt-0">
                  <PlanItemsTab planItemId={item?.id || ''} isReservation={formData.is_reservation} />
                </TabsContent>
              )}
              {formData.kind === 'digital_asset' && formData.digital_subtype === 'pass' && (
                <TabsContent value="pass_items" className="mt-0">
                  <PassRedeemableItemsTab passCatalogItemId={item?.id || ''} {...editor} />
                </TabsContent>
              )}
              <TabsContent value="procurement" className="mt-0">
                <ProcurementTab itemId={item?.id} siteId={currentSite?.id} />
              </TabsContent>
              <TabsContent value="inventory" className="mt-0">
                {item && <ProductInventoryCard catalogItemId={item.id} />}
              </TabsContent>
            </div>
          </div>
        </div>
      </Tabs>

      <AlertDialog open={showArchiveDialog} onOpenChange={setShowArchiveDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('catalog.form.archiveTitle') || 'Archive Product'}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('catalog.form.archiveConfirm', { name: item?.name || '' }) || `Are you sure you want to archive "${item?.name}"? This will hide it from the active catalog.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={archiving}>{t('common.cancel') || 'Cancel'}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                handleDelete()
              }}
              disabled={archiving}
              className="!bg-destructive !text-destructive-foreground hover:!bg-destructive/90"
            >
              {archiving ? (t('common.archiving') || "Archiving...") : (t('catalog.form.archive') || "Archive Product")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}