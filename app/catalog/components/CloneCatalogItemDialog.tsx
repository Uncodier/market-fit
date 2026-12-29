"use client"

import { useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/app/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogForm, DialogHeader, DialogTitle } from "@/app/components/ui/dialog"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import type { CatalogItem } from "@/app/types"
import { cloneCatalogItem } from "../clone-action"

export function CloneCatalogItemDialog({ item, onClose }: { item: CatalogItem; onClose: () => void }) {
  const router = useRouter()
  const [name, setName] = useState(`Copy of ${item.name}`.slice(0, 500))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending || !name.trim()) return
    setPending(true)
    setError("")
    try {
      const result = await cloneCatalogItem({ siteId: item.site_id, itemId: item.id, name: name.trim() })
      if (!result.id) {
        setError(result.error || "Could not clone item")
        setPending(false)
        return
      }
      toast.success("Item cloned")
      onClose()
      router.push(`/catalog/${result.id}`)
    } catch {
      setError("Could not confirm the copy. Check the catalog before retrying.")
      setPending(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose() }}>
      <DialogContent busy={pending} className="sm:max-w-md">
        <DialogForm onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Clone item</DialogTitle>
            <DialogDescription>Create a standalone copy of the saved details and pricing. It starts unlisted and off POS.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="clone-name">New item name</Label>
              <Input id="clone-name" required maxLength={500} value={name} disabled={pending} onChange={event => setName(event.target.value)} />
            </div>
            <p className="text-sm text-muted-foreground">SKU, stock, movements, sales, variants and linked records such as taxes, files and schedules are not copied.</p>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>Cancel</Button>
            <Button type="submit" data-permission="insert" disabled={pending || !name.trim()}>{pending ? "Cloning..." : "Clone item"}</Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  )
}