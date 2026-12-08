import { useEffect, useRef } from "react"
import { EditorContent } from "@tiptap/react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { Textarea } from "@/app/components/ui/textarea"
import type { RecordCategory } from "../actions"
import type { CategoryMarkdownEditor } from "../hooks/useCategoryMarkdownEditor"
import { RecordToolbar } from "../[id]/components/RecordToolbar"

type Props = {
  category: RecordCategory
  canEdit: boolean
  editor: CategoryMarkdownEditor
}

const proseClass = "prose prose-sm max-w-none break-words dark:prose-invert [&>*:first-child]:mt-0 [&>*:last-child]:mb-0"

function MarkdownPreview({ markdown }: { markdown: string }) {
  // Only admit the alignment wrapper written by the Record editor. Its content
  // still goes through ReactMarkdown with raw HTML and remote images disabled.
  const blocks = markdown.split(/(^<(?:p|h[1-6]) style="text-align: (?:center|right|justify)">[^\n]*<\/(?:p|h[1-6])>$)/m)
  return <div className={`${proseClass} overflow-x-auto`}>
    {blocks.map((block, index) => {
      const aligned = /^<(p|h[1-6]) style="text-align: (center|right|justify)">([^\n]*)<\/\1>$/.exec(block)
      const render = (text: string) => <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={["img"]}>{text}</ReactMarkdown>
      if (!aligned || index % 2 === 0) return <div key={index} className="contents">{render(block)}</div>
      const [, tag, align, text] = aligned
      const prefix = tag === "p" ? "" : `${"#".repeat(Number(tag[1]))} `
      const Tag = tag as "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6"
      return <ReactMarkdown key={index} skipHtml disallowedElements={["img"]} remarkPlugins={[remarkGfm]}
        components={{ [Tag]: ({ children }: { children?: React.ReactNode }) => <Tag style={{ textAlign: align as "center" | "right" | "justify" }}>{children}</Tag> }}>
        {prefix + text}
      </ReactMarkdown>
    })}
  </div>
}

export function CategoryMarkdown({ category, canEdit, editor: notes }: Props) {
  const { current, editor, begin, patch, close, save } = notes
  const previewRef = useRef<HTMLDivElement>(null)
  const markdown = category.content_markdown ?? ""

  useEffect(() => {
    if (!current || current.ready || !editor || !previewRef.current) return
    editor.chain().setMeta("addToHistory", false).setContent(previewRef.current.innerHTML, { emitUpdate: false }).run()
    patch({ ready: true })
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
    <section data-category-notes-editor aria-label="Category notes" className="mb-4 min-h-10 min-w-0 space-y-2">
      {current?.ready ? (
        <div onKeyDown={event => {
          if (current.saving || event.nativeEvent.isComposing) return
          if (event.key !== "Escape" && !(event.key === "Enter" && (event.metaKey || event.ctrlKey))) return
          event.preventDefault()
          event.stopPropagation()
          if (event.key === "Escape") close()
          else void save()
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
            <MarkdownPreview markdown={markdown} />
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
      onSave={() => void save()}
      onReload={close}
      onDelete={close}
      onToggleRightPanel={close}
      saveLabel={current.saving ? "Saving…" : "Save"}
      categoryNotes
    />
  </div>
}