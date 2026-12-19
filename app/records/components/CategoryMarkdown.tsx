import { useEffect, useRef } from "react"
import { EditorContent, type Editor } from "@tiptap/react"
import { RecordMarkdownPreview } from "./RecordMarkdownPreview"
import { Textarea } from "@/app/components/ui/textarea"
import type { RecordCategory } from "../actions"
import type { CategoryMarkdownEditor } from "../hooks/useCategoryMarkdownEditor"
import { RecordToolbar } from "../[id]/components/RecordToolbar"

type Props = {
  category: RecordCategory
  canEdit: boolean
  editor: CategoryMarkdownEditor
  onInsertMenu?: () => void
}

function getCategoryMarkdown(category: RecordCategory) {
  return category.content_markdown?.trim() ? category.content_markdown : ""
}

function isBlankTopLevelParagraph(editor: Editor) {
  const { empty, $from } = editor.state.selection
  return empty && $from.depth === 1 && $from.parent.type.name === "paragraph" &&
    $from.parent.children.every(node => node.isText && !node.textContent.trim())
}

export function CategoryMarkdown({ category, canEdit, editor: notes, onInsertMenu }: Props) {
  const { current, editor, begin, patch, close, save } = notes
  const previewRef = useRef<HTMLDivElement>(null)
  const markdown = getCategoryMarkdown(category)

  useEffect(() => {
    if (!current || current.ready || !editor || !previewRef.current) return
    editor.chain().setMeta("addToHistory", false).setContent(previewRef.current.innerHTML, { emitUpdate: false }).run()
    patch({ ready: true, previousEditor: undefined })
  }, [current, editor, patch])

  const ready = current?.ready
  useEffect(() => {
    if (ready) editor?.commands.focus("end", { scrollIntoView: false })
  }, [editor, ready])

  useEffect(() => {
    editor?.setEditable(!current?.saving, false)
  }, [editor, current?.saving])

  if (!markdown && !canEdit) return null

  return (
    <section data-category-notes-editor aria-label="Category notes" className="mt-3 min-h-10 min-w-0 space-y-2">
      {current?.ready ? (
        <div onKeyDown={event => {
          if (current.saving || event.nativeEvent.isComposing) return
          if (event.key === "/") {
            // Test the typed character, not the physical key: some layouts need Shift to type '/'.
            if (!onInsertMenu || !canEdit || !editor?.isEditable || current.conflict || editor.view.composing ||
              event.defaultPrevented || event.nativeEvent.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey) return
            if (!isBlankTopLevelParagraph(editor)) return
            event.preventDefault()
            event.stopPropagation()
            onInsertMenu()
            return
          }
          if (event.key !== "Escape" && !(event.key === "Enter" && (event.metaKey || event.ctrlKey))) return
          event.preventDefault()
          event.stopPropagation()
          if (event.key === "Escape") close()
          else void save({ retry: true })
        }}>
          <EditorContent editor={editor} />
        </div>
      ) : (
        <>
          <div ref={previewRef} hidden={!markdown} tabIndex={markdown && canEdit ? 0 : undefined}
            role={markdown && canEdit ? "group" : undefined} aria-label={markdown && canEdit ? "Edit category notes" : undefined}
            className={canEdit && markdown ? "min-h-10 cursor-text focus-visible:bg-muted/30 focus-visible:outline-none" : undefined}
            onClick={event => { if (!(event.target instanceof Element && event.target.closest("a"))) begin() }}
            onKeyDown={event => {
              if (canEdit && event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault()
                begin()
              }
            }}>
            <RecordMarkdownPreview markdown={markdown} />
          </div>
          {!markdown && canEdit && <Textarea rows={1} readOnly aria-label="Category notes (Markdown)"
            className="min-h-10 resize-none rounded-none border-0 bg-transparent p-0 text-base leading-6 shadow-none focus-visible:ring-0"
            placeholder="Write category notes…" onFocus={begin} onClick={begin} />}
        </>
      )}
      {current?.error && <p role="alert" className="text-sm text-destructive">{current.error}</p>}
    </section>
  )
}

export function CategoryMarkdownToolbar({ editor: notes }: { editor: CategoryMarkdownEditor }) {
  const { current, editor, close, save } = notes
  if (!current) return null

  return <div data-category-notes-editor role="group" aria-label="Markdown formatting" className="min-w-0 flex-1">
    <RecordToolbar
      editor={current.ready ? editor : null}
      activeView="document"
      hasChanges={current.ready}
      isSaving={current.saving}
      saveStatus={current.saving ? "saving" : current.conflict ? "conflict" : current.error ? "error" : "unsaved"}
      isEditorFocused
      isRightPanelOpen={false}
      onSave={() => void save({ retry: true })}
      onReload={close}
      onDelete={close}
      onToggleRightPanel={close}
      saveLabel={current.saving ? "Saving…" : "Save"}
      categoryNotes
    />
  </div>
}