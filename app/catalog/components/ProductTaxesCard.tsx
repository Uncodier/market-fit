"use client"

import { useEffect, useState } from "react"
import { useSite } from "@/app/context/SiteContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import {
  listTaxes,
  getCatalogItemTaxes,
  addCatalogItemTax,
  removeCatalogItemTax,
  findOrCreateTax,
} from "../tax-actions"
import { Tax, CatalogItemTax } from "@/app/types"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { Switch } from "@/app/components/ui/switch"
import { PlusCircle } from "@/app/components/ui/icons"
import { formatTaxRateLabel } from "@/app/commerce/taxes"
import { toast } from "sonner"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/app/components/ui/dialog"

interface ProductTaxesCardProps {
  catalogItemId: string
}

export function ProductTaxesCard({ catalogItemId }: ProductTaxesCardProps) {
  const { currentSite } = useSite()
  const { t } = useLocalization()
  
  const [taxes, setTaxes] = useState<Tax[]>([])
  const [linked, setLinked] = useState<CatalogItemTax[]>([])
  const [loading, setLoading] = useState(true)
  
  // Dialog state
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [newName, setNewName] = useState("")
  const [newRate, setNewRate] = useState("16")
  const [isSubmitting, setIsSubmitting] = useState(false)

  const siteId = currentSite?.id
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!siteId) return
    let active = true
    void Promise.all([getCatalogItemTaxes(catalogItemId), listTaxes(siteId, true)]).then(([linkedRes, taxesRes]) => {
      if (!active) return
      if (linkedRes.error) toast.error(linkedRes.error)
      if (taxesRes.error) toast.error(taxesRes.error)
      setLinked(linkedRes.data || [])
      setTaxes(taxesRes.data || [])
    }).catch(() => {
      if (active) toast.error("Failed to load taxes")
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [siteId, catalogItemId, revision])

  const handleToggleTax = async (tax: Tax, isLinked: boolean, linkId?: string) => {
    if (!currentSite) return

    try {
      if (isLinked && linkId) {
        const { error } = await removeCatalogItemTax(linkId)
        if (error) throw new Error(error)
        setLinked((prev) => prev.filter((l) => l.id !== linkId))
        toast.success(`Tax "${tax.name}" removed`)
      } else if (!isLinked) {
        const { data, error } = await addCatalogItemTax(currentSite.id, catalogItemId, tax.id)
        if (error) throw new Error(error)
        if (data) {
          setLinked((prev) => [...prev, data])
          toast.success(`Tax "${tax.name}" applied`)
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update tax status")
    }
  }

  const handleCreateTax = async () => {
    if (!currentSite) return
    const rateVal = parseFloat(newRate)
    
    if (!newName.trim()) {
      toast.error("Tax name is required")
      return
    }
    if (isNaN(rateVal) || rateVal < 0 || rateVal > 100) {
      toast.error("Enter a valid tax rate between 0 and 100")
      return
    }

    setIsSubmitting(true)
    try {
      const { tax, error } = await findOrCreateTax(currentSite.id, newName, rateVal)
      if (error) throw new Error(error)
      if (!tax) throw new Error("Failed to create tax")

      // Automatically link the newly created tax
      const { error: linkError } = await addCatalogItemTax(currentSite.id, catalogItemId, tax.id)
      if (linkError) {
        // If it's already linked we just silently ignore, but other errors throw
        if (linkError !== "Tax is already linked to this product") {
           throw new Error(linkError)
        }
      }

      toast.success("Tax created and applied successfully")
      setIsModalOpen(false)
      setNewName("")
      setNewRate("16")
      setLoading(true)
      setRevision(value => value + 1)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create tax")
    } finally {
      setIsSubmitting(false)
    }
  }

  const linkedTaxMap = new Map(linked.map((l) => [l.tax_id, l]))

  return (
    <section id="product-taxes" className="min-w-0 space-y-3 border-t border-border/50 pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {t("catalog.taxes.title") || "Taxes"}
        </h2>
        <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm">
              <PlusCircle className="mr-2 h-4 w-4" /> {t("catalog.taxes.createAction") || "Create Tax"}
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle>{t("catalog.taxes.create") || "Create New Tax"}</DialogTitle>
              <DialogDescription>
                {t("catalog.taxes.createDescription") || "Create a new tax rate for this site and automatically apply it to this product."}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="tax-name">{t("catalog.taxes.name") || "Name"}</Label>
                <Input
                  id="tax-name"
                  placeholder="e.g. VAT, Sales Tax"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="tax-rate">{t("catalog.taxes.rate") || "Rate (%)"}</Label>
                <Input
                  id="tax-rate"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={newRate}
                  onChange={(e) => setNewRate(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsModalOpen(false)} disabled={isSubmitting}>
                {t("common.cancel") || "Cancel"}
              </Button>
              <Button onClick={handleCreateTax} disabled={isSubmitting || !newName.trim()}>
                {isSubmitting ? (t("common.creating") || "Creating...") : (t("catalog.taxes.createAction") || "Create Tax")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div>
        {loading ? (
          <div className="space-y-4">
            <div className="h-10 bg-muted/50 rounded animate-pulse" />
            <div className="h-10 bg-muted/50 rounded animate-pulse" />
          </div>
        ) : taxes.length > 0 ? (
          <ul className="divide-y divide-border/50">
            {taxes.map(tax => {
              const link = linkedTaxMap.get(tax.id)
              return <li key={tax.id} className="flex min-w-0 items-center gap-3 py-2 text-sm">
                <Label htmlFor={`tax-${tax.id}`} className="min-w-0 flex-1 break-words">{tax.name}</Label>
                <span className="text-muted-foreground">{formatTaxRateLabel(tax.rate)}</span>
                <Switch id={`tax-${tax.id}`} checked={!!link} onCheckedChange={() => handleToggleTax(tax, !!link, link?.id)} />
              </li>
            })}
          </ul>
        ) : (
          <div className="text-center py-8 bg-muted/20 rounded-lg border border-dashed">
            <p className="text-muted-foreground text-sm">
              {t("catalog.taxes.empty") || "No taxes are configured for this site yet. Create one to apply it to products."}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}
