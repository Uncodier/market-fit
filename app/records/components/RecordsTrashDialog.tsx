"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { emptyRecordTrash, getRecordTrash, restoreAllRecordTrash, restoreRecord, restoreRecordCategory } from "../trash-actions"
import type { TrashItem } from "../trash-actions"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/app/components/ui/dialog"
import { Button } from "@/app/components/ui/button"

type BulkAction = "restore" | "empty"

interface Props {
  siteId: string
  initialAction?: BulkAction
  onClose: () => void
  onRestored: () => void
}

// The page mounts a fresh dialog for each site/open, never reusing another site's list.
export function RecordsTrashDialog({ siteId, initialAction, onClose, onRestored }: Props) {
  const [items, setItems] = useState<TrashItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState(initialAction)
  const active = useRef(false)
  const busy = useRef(false)
  const request = useRef(0)

  const load = useCallback(() => {
    const current = ++request.current
    return getRecordTrash(siteId).then(result => {
      if (!active.current || current !== request.current) return
      if (result.error || !result.items) {
        setError(result.error || "Unable to load Trash")
        setItems([])
      } else setItems(result.items)
    }).catch(() => {
      if (active.current && current === request.current) {
        setItems([])
        setError("Unable to load Trash. Please try again.")
      }
    }).finally(() => {
      if (active.current && current === request.current) setLoading(false)
    })
  }, [siteId])

  useEffect(() => {
    active.current = true
    void load()
    return () => { active.current = false }
  }, [load])

  const reload = () => {
    setLoading(true)
    setError(null)
    return load()
  }

  const submit = async (action: TrashItem | BulkAction) => {
    if (busy.current || loading || !items.length) return
    busy.current = true
    setPending(typeof action === "string" ? action : `${action.kind}:${action.id}`)
    setError(null)
    try {
      const result = await (action === "empty" ? emptyRecordTrash(siteId)
        : action === "restore" ? restoreAllRecordTrash(siteId)
        : action.kind === "category" ? restoreRecordCategory(action.id) : restoreRecord(action.id))
      if (!active.current) return
      if (result.error || !result.success) {
        setError(result.error || "Unable to change Trash")
        return
      }
      setConfirmation(undefined)
      await reload()
      if (!active.current) return
      try {
        await onRestored()
      } catch {
        if (active.current) setError("Trash was updated, but the records view could not refresh. Reload the page.")
      }
    } catch {
      if (active.current) {
        setItems([])
        setConfirmation(undefined)
        setError("Unable to confirm the change. Reload Trash to check its current contents.")
      }
    } finally {
      busy.current = false
      if (active.current) setPending(null)
    }
  }

  const confirming = !loading && items.length > 0 && confirmation
  const roots = items.filter(item => !item.deletion_root_category_id ||
    (item.kind === "category" && item.id === item.deletion_root_category_id))

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy.current) onClose() }}>
      <DialogContent busy={!!pending}>
        <DialogHeader>
          <DialogTitle>{confirming === "empty" ? "Empty Trash?" : confirming === "restore" ? "Restore all items?" : "Records Trash"}</DialogTitle>
          <DialogDescription>
            {confirming === "empty" ? "Permanently delete all records and collections in this workspace’s Records Trash? This cannot be undone."
              : confirming === "restore" ? "Restore all deleted records and collections in this workspace’s Records Trash?"
              : <>Restore deleted records and collections. Restoring a collection restores its records and
            subcategories deleted with it. Items already in Trash before that deletion stay in Trash.
            Restore a deleted parent collection before restoring an individual item within it.</>}
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {loading ? <p role="status">Loading Trash...</p> : confirming ? (
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={!!pending} onClick={() => { setConfirmation(undefined); setError(null) }}>Cancel</Button>
            <Button variant={confirming === "empty" ? "destructive" : "default"} disabled={!!pending} onClick={() => void submit(confirming)}>
              {confirming === "empty" ? (pending ? "Emptying..." : "Empty Trash") : (pending ? "Restoring..." : "Restore all")}
            </Button>
          </div>
        ) : (
          <>
            {!error && items.length === 0 && <p>Trash is empty.</p>}
            <ul className="max-h-96 overflow-y-auto space-y-3" aria-label="Deleted items">
              {roots.map(item => (
                <li key={`${item.kind}:${item.id}`} className="flex items-center justify-between gap-4 border-b pb-3">
                  <div className="min-w-0">
                    <p className="break-words font-medium">{item.title}</p>
                    <p className="text-sm text-muted-foreground">
                      {item.kind === "category" ? "Collection" : "Record"} · Deleted {new Date(item.deleted_at).toLocaleString()}
                    </p>
                  </div>
                  <Button variant="outline" disabled={!!pending} aria-label={`Restore ${item.title}`} onClick={() => void submit(item)}>
                    {pending === `${item.kind}:${item.id}` ? "Restoring..." : "Restore"}
                  </Button>
                </li>
              ))}
            </ul>
            {items.length > 0 && <div className="flex justify-end gap-2">
              <Button variant="outline" disabled={!!pending} onClick={() => { setConfirmation("restore"); setError(null) }}>Restore all</Button>
              <Button variant="outline" disabled={!!pending} onClick={() => { setConfirmation("empty"); setError(null) }}>Empty Trash</Button>
            </div>}
          </>
        )}
        {!loading && error && <Button variant="outline" disabled={!!pending} onClick={() => void reload()}>Reload Trash</Button>}
      </DialogContent>
    </Dialog>
  )
}