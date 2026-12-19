import { useEffect, useEffectEvent, useRef, useState } from "react"
import { useEditor, type Editor } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import TextAlign from "@tiptap/extension-text-align"
import type { RecordCategory } from "../actions"
import { CATEGORY_MARKDOWN_LIMIT } from "../lib/category-markdown"
import { htmlToMarkdown } from "../[id]/record-markdown"

export type SaveCategoryMarkdown = (category: RecordCategory, markdown: string) => Promise<{ error?: string; conflict?: boolean }>

type Session = {
  id: symbol
  category: RecordCategory
  draft: string
  previousEditor?: Editor | null
  ready: boolean
  saving: boolean
  conflict?: boolean
  error?: string
}

export function useCategoryMarkdownEditor(category: RecordCategory | undefined, canEdit: boolean, onSave: SaveCategoryMarkdown) {
  const [session, setSession] = useState<Session | null>(null)
  const saveInFlight = useRef<symbol | null>(null)
  const current = canEdit && session?.category.id === category?.id && session?.category.site_id === category?.site_id
    ? session : null
  // A draft must not follow the user to another category, site, or view.
  if (session && !current) setSession(null)

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    extensions: [StarterKit, TextAlign.configure({ types: ["heading", "paragraph"] })],
    editorProps: {
      attributes: {
        class: "prose prose-sm dark:prose-invert max-w-none !min-h-10 break-words !p-0 outline-none [&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
        role: "textbox", "aria-multiline": "true", "aria-label": "Category notes (Markdown)",
      },
    },
    onUpdate: ({ editor }) => {
      patch({ draft: editor.isEmpty ? "" : htmlToMarkdown(editor.getHTML(), { documentBlocks: true }) })
    },
  }, [current?.id])

  function begin() {
    if (!category || !canEdit || current) return
    setSession({ id: Symbol(), category, draft: category.content_markdown ?? "", previousEditor: editor, ready: false, saving: false })
  }

  function patch(updates: Partial<Session>) {
    setSession(session => session && session.id === current?.id ? { ...session, ...updates } : session)
  }

  function close() {
    setSession(session => session?.id === current?.id ? null : session)
  }

  async function save({ retry = false } = {}): Promise<boolean> {
    if (!current) return true
    if (current.saving || saveInFlight.current === current.id || current.conflict || (current.error && !retry)) return false
    if (current.draft === (current.category.content_markdown ?? "")) {
      close()
      return true
    }
    if (current.draft.length > CATEGORY_MARKDOWN_LIMIT) {
      patch({ error: `Category notes must be ${CATEGORY_MARKDOWN_LIMIT.toLocaleString("en-US")} characters or fewer.` })
      return false
    }
    saveInFlight.current = current.id
    patch({ saving: true, error: undefined })
    try {
      const result = await onSave(current.category, current.draft)
      if (result.error || result.conflict) {
        patch({ error: result.error || "This category changed elsewhere. Reload before saving again.", conflict: result.conflict })
        return false
      }
      close()
      return true
    } catch {
      patch({ error: "Could not save category notes. Try again." })
      return false
    } finally {
      if (saveInFlight.current === current.id) saveInFlight.current = null
      patch({ saving: false })
    }
  }

  function finishEditing() {
    if (current && !current.error) void save()
  }

  const onOutsideClick = useEffectEvent((event: MouseEvent) => {
    if (!(event.target instanceof Element) || event.target.closest("[data-category-notes-editor]")) return
    finishEditing()
  })

  const isEditing = Boolean(current)
  useEffect(() => {
    if (!isEditing) return
    document.addEventListener("click", onOutsideClick, true)
    return () => document.removeEventListener("click", onOutsideClick, true)
  }, [isEditing])

  // Tiptap replaces the editor in an effect after the session changes. Never seed the outgoing instance.
  const sessionEditor = current?.previousEditor === editor ? null : editor
  return { current, editor: sessionEditor, begin, close, save, patch, finishEditing }
}

export type CategoryMarkdownEditor = ReturnType<typeof useCategoryMarkdownEditor>