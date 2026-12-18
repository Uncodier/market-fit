import { useId, useLayoutEffect, useRef, useState } from "react"
import { Button } from "@/app/components/ui/button"
import { FileText, Folder, Plus } from "@/app/components/ui/icons"
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/app/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { useLocalization } from "@/app/context/LocalizationContext"
import { createRecordCategory, type RecordCategory } from "../actions"
import type { CategoryMarkdownEditor } from "../hooks/useCategoryMarkdownEditor"
import { CategoryMarkdown } from "./CategoryMarkdown"

interface Props {
  category: RecordCategory
  editor: CategoryMarkdownEditor
  canEditNotes: boolean
  canInsert: boolean
  creatingEntry: boolean
  createEntry: (categoryId: string, stillHere: () => boolean) => Promise<void>
  refresh: () => Promise<void>
}

/** Keyed by workspace/category and insert access. A late save must never act on a different page. */
export function CategoryBlockComposer({ category, editor, canEditNotes, canInsert, creatingEntry, createEntry, refresh }: Props) {
  const { t } = useLocalization()
  const [menu, setMenu] = useState(false)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const active = useRef(false), locked = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const returnToNotes = useRef(false)
  const namedDialog = useRef(false)
  const titleId = useId()
  useLayoutEffect(() => { active.current = true; return () => { active.current = false } }, [])

  const disabled = busy || creatingEntry || !!editor.current?.saving
  const canStart = () => active.current && canInsert && !disabled && !locked.current
  function openFromNotes() {
    if (!canStart()) return
    returnToNotes.current = true
    setMenu(true)
  }
  async function choose(kind: "entry" | "page") {
    if (!canStart()) return
    returnToNotes.current = false
    locked.current = true
    setBusy(true)
    setError("")
    try {
      if (editor.current && (editor.current.error || !await editor.save())) {
        if (active.current) setError(t("records.blocks.notesFirst") || "Save or discard your notes before inserting a block.")
        return
      }
      if (!active.current) return
      if (kind === "entry") await createEntry(category.id, () => active.current)
      else { namedDialog.current = true; setName(""); setNaming(true) }
    } finally {
      locked.current = false
      if (active.current) setBusy(false)
    }
  }

  async function createPage() {
    const title = name.trim()
    if (!canStart() || !title || title.length > 240) return
    locked.current = true
    setBusy(true)
    setError("")
    try {
      const result = await createRecordCategory({ site_id: category.site_id, parent_category_id: category.id, name: title })
      if (!active.current) return
      if (result.error || !result.category?.id) {
        setError(result.error || t("records.blocks.failed") || "Check the page list before trying again.")
        return
      }
      // The insert is confirmed. Never leave a submit-ready form open while reconciling the list.
      setNaming(false)
      await refresh()
    } catch {
      if (active.current) setError(t("records.blocks.failed") || "Check the page list before trying again.")
    } finally {
      locked.current = false
      if (active.current) setBusy(false)
    }
  }

  return <>
    <CategoryMarkdown category={category} canEdit={canEditNotes} editor={editor} onInsertMenu={canInsert && !disabled ? openFromNotes : undefined} />
    {canInsert && <div data-category-notes-editor className="mt-1">
      <DropdownMenu open={menu} onOpenChange={setMenu}>
        <DropdownMenuTrigger asChild>
          <Button ref={trigger} type="button" variant="ghost" size="sm" data-permission="insert" disabled={disabled}
            className="-ml-2 h-9 max-w-full justify-start gap-2 rounded-md px-2 text-sm font-normal text-muted-foreground [@media(any-pointer:coarse)]:min-h-11"
            aria-label={t("records.blocks.insert") || "Insert block"} aria-keyshortcuts="/"
            onKeyDown={e => { if (e.key === "/" && !e.altKey && !e.metaKey && !e.ctrlKey && !e.nativeEvent.isComposing) { e.preventDefault(); setMenu(true) } }}>
            <Plus aria-hidden className="size-4 shrink-0" />{t("records.blocks.hint") || "Press / to insert a block"}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent data-category-notes-editor align="start" aria-label={t("records.blocks.insert") || "Insert block"}
          onCloseAutoFocus={e => {
            if (namedDialog.current) e.preventDefault()
            else if (returnToNotes.current && editor.editor && !editor.editor.isDestroyed) {
              e.preventDefault(); editor.editor.commands.focus(undefined, { scrollIntoView: false })
            }
            returnToNotes.current = false
          }}>
          <DropdownMenuItem onSelect={() => void choose("entry")}><FileText aria-hidden className="mr-2 size-4" />{t("records.blocks.entry") || "New entry"}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void choose("page")}><Folder aria-hidden className="mr-2 size-4" />{t("records.blocks.page") || "New page"}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {error && !naming && <p role="alert" className="mt-1 text-sm text-destructive">{error}</p>}
      <Dialog open={naming} onOpenChange={open => { if (!locked.current) { setNaming(open); setError("") } }}>
        <DialogContent data-category-notes-editor size="sm" busy={busy} aria-describedby={undefined}
          onCloseAutoFocus={e => { e.preventDefault(); namedDialog.current = false; trigger.current?.focus() }}>
          <DialogHeader><DialogTitle>{t("records.blocks.page") || "New page"}</DialogTitle></DialogHeader>
          <form onSubmit={e => { e.preventDefault(); void createPage() }}>
            <DialogBody className="space-y-2">
              <Label htmlFor={titleId}>{t("records.blocks.title") || "Page title"}</Label>
              <Input id={titleId} value={name} maxLength={240} disabled={busy} onChange={e => setName(e.target.value)} autoFocus />
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => { setNaming(false); setError("") }}>{t("common.cancel") || "Cancel"}</Button>
              <Button type="submit" data-permission="insert" disabled={busy || !name.trim()}>{t("records.blocks.create") || "Create page"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>}
  </>
}