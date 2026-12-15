"use client"

import React, { useMemo, useState, useEffect } from "react"
import { toast } from "sonner"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { DatePicker } from "@/app/components/ui/date-picker"
import { Label } from "@/app/components/ui/label"
import { format } from "date-fns"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogForm,
  DialogHeader,
  DialogTitle,
} from "@/app/components/ui/dialog"
import { Textarea } from "@/app/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import { displayExpenseRelations, initialExpenseForm, type EditableExpense } from "./expense-form"
import { resolveRelationId } from "@/app/commerce/resolve-relation"
import { createExpense, updateExpense } from "@/app/transactions/actions"
import { getActiveExpenseAccounts } from "@/app/accounting/chart"
import { upsertPolizaForExpense, removePolizaForSource } from "@/app/accounting/ensure"
import { AccountingAccount, CatalogItem, CatalogCategory, Location } from "@/app/types"
import { Lead } from "@/app/leads/types"
import { createClient } from "@/lib/supabase/client"
import { useLocalization } from "@/app/context/LocalizationContext"
import { listLocations } from "@/app/inventory/actions"
import { listCatalogItems, listCatalogCategories } from "@/app/catalog/actions"
import { getLeads } from "@/app/leads/actions"
import { useSite } from "@/app/context/SiteContext"
import { COMMON_CURRENCIES } from "@/app/lib/currencies"
import { ExpenseAttributionFields } from "./ExpenseAttributionFields"
import { ExpensePayableFields, type PayableDraft } from "./ExpensePayableFields"
import { notifyPayablesChanged, usePayablePermission } from "./payable-workflow"

interface CreateExpenseDialogProps {
  siteId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  expenseToEdit?: EditableExpense | null;
  allowPayable?: boolean;
}

export function CreateExpenseDialog(props: CreateExpenseDialogProps) {
  return props.open ? <ExpenseForm key={`${props.siteId}:${props.expenseToEdit?.id || 'new'}`} {...props} /> : null
}

function ExpenseForm({ siteId, open, onOpenChange, onSuccess, expenseToEdit, allowPayable }: CreateExpenseDialogProps) {
  const { t } = useLocalization()
  const { currentSite } = useSite()
  const [loading, setLoading] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const canCreatePayable = usePayablePermission(siteId, "insert")
  const [payable, setPayable] = useState<PayableDraft | null>(null)
  const requestId = React.useRef("")
  const submitting = React.useRef(false)
  const [campaigns, setCampaigns] = useState<{ id: string; title: string }[]>([])
  const [locations, setLocations] = useState<Location[]>([])
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([])
  const [catalogCategories, setCatalogCategories] = useState<CatalogCategory[]>([])
  const [leads, setLeads] = useState<Lead[]>([])
  const [expenseCategories, setExpenseCategories] = useState<AccountingAccount[]>([])

  const isEditing = Boolean(expenseToEdit?.id)
  const accountingState =
    expenseToEdit?.accountingState || expenseToEdit?.accounting_state || "pending"

  const [formData, setFormData] = useState(() =>
    initialExpenseForm(expenseToEdit, currentSite?.settings?.currency || "USD"))

  useEffect(() => {
    async function loadData() {
      if (!siteId || !open) return;
      const supabase = createClient()
      const { data } = await supabase
        .from('campaigns')
        .select('id, title')
        .eq('site_id', siteId)
        .order('title')
      if (data) setCampaigns(data)

      const locRes = await listLocations(siteId)
      if (locRes.data) setLocations(locRes.data)
      if (!isEditing && locRes.data?.length === 1) {
        const location = locRes.data[0]
        setFormData(prev => prev.locationValue ? prev : { ...prev, locationValue: { mode: "existing", id: location.id, label: location.name } })
      }

      const itemsRes = await listCatalogItems({ siteId, pageSize: 200 })
      if (itemsRes.data) setCatalogItems(itemsRes.data as CatalogItem[])

      const catRes = await listCatalogCategories(siteId)
      if (catRes.data) setCatalogCategories(catRes.data as CatalogCategory[])

      const leadsRes = await getLeads(siteId)
      if (leadsRes.leads) setLeads(leadsRes.leads)

      const accounts = await getActiveExpenseAccounts(siteId)
      setExpenseCategories(accounts)
      if (accounts.length > 0 && !isEditing) {
        setFormData(prev => ({
          ...prev,
          category: prev.category && accounts.some(a => (a.key || a.code) === prev.category)
            ? prev.category
            : (accounts[0].key || accounts[0].code),
        }))
      }
    }
    void loadData().catch(() => toast.error("Unable to load all expense form options."))
  }, [siteId, open, isEditing])

  const effectiveAccountLabel = useMemo(() => {
    const categoryKey = formData.category
    const selectedCategory = expenseCategories.find(a => (a.key || a.code) === categoryKey)
    let label = selectedCategory?.label || categoryKey

    if (categoryKey === 'cogs') {
      const selectedItem = formData.catalogItemValue
      const catId =
        (formData.catalogCategoryValue?.mode === 'existing' && formData.catalogCategoryValue.id) ||
        (selectedItem?.mode === 'existing'
          ? catalogItems.find(i => i.id === selectedItem.id)?.category_id
          : null)
      const cat = catalogCategories.find(c => c.id === catId)
      if (cat?.cogs_account_key) {
        const override = expenseCategories.find(a => (a.key || a.code) === cat.cogs_account_key)
        label = override?.label || cat.cogs_account_key
      }
    }
    return label
  }, [formData, expenseCategories, catalogCategories, catalogItems])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting.current || expenseToEdit?.payable || expenseToEdit?.payable_vendor_company_id) return
    if (payable) {
      if (!allowPayable || !canCreatePayable || isEditing) return toast.error("Payable creation is not available.")
      if (payable.vendor?.mode !== "existing") return toast.error("Choose a supplier company for this payable expense.")
      if (!(Number(formData.amount) > 0)) return toast.error("A payable expense must have a positive amount.")
      if (payable.dueDate && payable.dueDate < formData.date) return toast.error("Due date cannot precede the expense date.")
    }
    if (!formData.amount || isNaN(parseFloat(formData.amount))) {
      toast.error(t('expenses.error.invalidAmount') || "Please enter a valid amount")
      return
    }

    submitting.current = true
    setLoading(true)
    try {
      const { id: resolvedCampaignId, error: campaignError } = await resolveRelationId("campaign", formData.campaignValue, siteId)
      if (campaignError) throw new Error(`Campaign error: ${campaignError}`)

      const { id: resolvedLocationId, error: locationError } = await resolveRelationId("location", formData.locationValue, siteId)
      if (locationError) throw new Error(`Location error: ${locationError}`)

      const { id: resolvedLeadId, error: leadError } = await resolveRelationId("lead", formData.leadValue, siteId)
      if (leadError) throw new Error(`Lead error: ${leadError}`)

      const { id: resolvedCatalogItemId, error: catalogItemError } = await resolveRelationId("catalog_item", formData.catalogItemValue, siteId)
      if (catalogItemError) throw new Error(`Catalog item error: ${catalogItemError}`)

      let resolvedCatalogCategoryId: string | null = null
      if (formData.catalogCategoryValue) {
        const { id, error } = await resolveRelationId("catalog_category", formData.catalogCategoryValue, siteId)
        if (error) throw new Error(`Catalog category error: ${error}`)
        resolvedCatalogCategoryId = id
      } else if (resolvedCatalogItemId) {
        resolvedCatalogCategoryId = catalogItems.find(i => i.id === resolvedCatalogItemId)?.category_id || null
      }

      const payload = {
        siteId,
        type: formData.type as 'fixed' | 'variable',
        amount: parseFloat(formData.amount),
        currency: formData.currency,
        category: formData.category,
        date: formData.date,
        description: formData.notes.trim() || undefined,
        campaignId: resolvedCampaignId,
        locationId: resolvedLocationId,
        leadId: resolvedLeadId,
        catalogItemId: resolvedCatalogItemId,
        catalogCategoryId: resolvedCatalogCategoryId
      }

      const result = expenseToEdit?.id
        ? await updateExpense(expenseToEdit.id, payload)
        : await createExpense(payable && payable.vendor?.mode === "existing" ? { ...payload, payable: {
          vendorCompanyId: payable.vendor.id, dueDate: payable.dueDate || null, requestId: requestId.current ||= crypto.randomUUID(),
        } } : payload)

      if (result.error) {
        toast.error(result.error)
      } else {
        if (payable) notifyPayablesChanged(siteId)
        toast.success(isEditing
          ? (t('expenses.success.updated') || "Expense updated successfully")
          : (t('expenses.success.created') || "Expense created successfully"))
        onOpenChange(false)
        onSuccess()
      }
    } catch (error) {
      console.error("Error saving expense:", error)
      toast.error(t('expenses.error.save') || "Failed to save expense")
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }

  const handlePublish = async () => {
    if (!isEditing || !expenseToEdit?.id) return
    if (parseFloat(formData.amount || "0") <= 0) {
      toast.error(t('expenses.error.publishAmount') || "Amount must be greater than zero to publish")
      return
    }
    setPublishing(true)
    try {
      await upsertPolizaForExpense(expenseToEdit.id, siteId)
      toast.success(t('expenses.success.published') || "Expense published to journal")
      onSuccess()
      onOpenChange(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : (t('expenses.error.publish') || "Failed to publish"))
    } finally {
      setPublishing(false)
    }
  }

  const handleUnpublish = async () => {
    if (!isEditing || !expenseToEdit?.id) return
    setPublishing(true)
    try {
      await removePolizaForSource('expense', expenseToEdit.id)
      toast.success(t('expenses.success.unpublished') || "Expense unpublished")
      onSuccess()
      onOpenChange(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : (t('expenses.error.unpublish') || "Failed to unpublish"))
    } finally {
      setPublishing(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md" busy={loading || publishing}>
        <DialogForm onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>
              {isEditing
                ? (t('expenses.edit.title') || "Edit Expense")
                : (t('expenses.create.title') || "Create Expense")}
            </DialogTitle>
            <DialogDescription>
              {isEditing
                ? (t('expenses.edit.desc') || "Update the details of this expense.")
                : (t('expenses.create.desc') || "Add a new expense for your site.")}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label htmlFor="amount">{t('expenses.field.amount') || "Amount"}</Label>
                <Input
                  id="amount"
                  type="number"
                  step="0.01"
                  min="0"
                  value={formData.amount}
                  onChange={(e) => setFormData(prev => ({ ...prev, amount: e.target.value }))}
                  required
                  placeholder="0.00"
                  className="h-12"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="currency">{t('expenses.field.currency') || "Currency"}</Label>
                <Select value={formData.currency} onValueChange={(val) => setFormData(prev => ({ ...prev, currency: val }))}>
                  <SelectTrigger id="currency" className="h-12">
                    <SelectValue placeholder={t('expenses.placeholder.currency') || "Select currency"} />
                  </SelectTrigger>
                  <SelectContent>
                    {COMMON_CURRENCIES.map(opt => (
                      <SelectItem key={opt.code} value={opt.code}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label htmlFor="type">{t('expenses.field.type') || "Type"}</Label>
                <Select value={formData.type} onValueChange={(val) => setFormData(prev => ({ ...prev, type: val }))}>
                  <SelectTrigger id="type" className="h-12">
                    <SelectValue placeholder={t('expenses.placeholder.selectType') || "Select type"} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fixed">{t('expenses.type.fixed') || "Fixed"}</SelectItem>
                    <SelectItem value="variable">{t('expenses.type.variable') || "Variable"}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="date">{t('expenses.field.date') || "Date"}</Label>
                <DatePicker
                  date={formData.date ? new Date(`${formData.date}T12:00:00`) : undefined}
                  setDate={(next) => setFormData(prev => ({ ...prev, date: format(next, "yyyy-MM-dd") }))}
                  className="h-12 w-full"
                />
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="category">{t('expenses.field.account') || "Account"}</Label>
              <Select value={formData.category} onValueChange={(val) => setFormData(prev => ({ ...prev, category: val }))}>
                <SelectTrigger id="category" className="h-12">
                  <SelectValue placeholder={t('expenses.placeholder.selectAccount') || "Select account"} />
                </SelectTrigger>
                <SelectContent>
                  {expenseCategories.map(cat => (
                    <SelectItem key={cat.key || cat.code} value={cat.key || cat.code}>{cat.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {t('expenses.field.effectiveAccount') || "Effective account"}: {effectiveAccountLabel}
              </p>
            </div>

            {!isEditing && allowPayable && (canCreatePayable || payable) && <ExpensePayableFields
              draft={payable} onChange={setPayable} disabled={loading || !canCreatePayable} />}

            <ExpenseAttributionFields
              formData={displayExpenseRelations(formData, campaigns, locations, catalogItems, catalogCategories, leads)}
              setFormData={setFormData}
              campaigns={campaigns}
              locations={locations}
              catalogItems={catalogItems}
              catalogCategories={catalogCategories}
              leads={leads}
              campaignPlaceholder={t('expenses.placeholder.campaign') || "Select campaign (optional)"}
              campaignEmpty={t('expenses.empty.campaign') || "No campaigns found"}
            />

            <div className="grid gap-2">
              <Label htmlFor="notes">{t('expenses.field.notes') || "Notes"}</Label>
              <Textarea
                id="notes"
                value={formData.notes}
                onChange={(e) => setFormData(prev => ({ ...prev, notes: e.target.value }))}
                placeholder={t('expenses.placeholder.notes') || "Optional description"}
                className="min-h-[80px]"
              />
            </div>
          </DialogBody>
          <DialogFooter className="sm:justify-between">
            <div className="flex gap-2">
              {isEditing && accountingState !== 'posted' && (
                <Button type="button" variant="outline" onClick={handlePublish} disabled={loading || publishing}>
                  {publishing ? (t('common.publishing') || "Publishing...") : (t('common.publish') || "Publish")}
                </Button>
              )}
              {isEditing && accountingState === 'posted' && (
                <Button type="button" variant="outline" onClick={handleUnpublish} disabled={loading || publishing}>
                  {publishing ? (t('common.saving') || "Saving...") : (t('common.unpublish') || "Unpublish")}
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={loading || publishing}>
                {t('common.close') || "Close"}
              </Button>
              <Button type="submit" data-permission={payable && canCreatePayable ? "allow" : undefined} disabled={loading || publishing}>
                {loading ? (t('common.saving') || "Saving...") : (t('common.save') || "Save")}
              </Button>
            </div>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  )
}
