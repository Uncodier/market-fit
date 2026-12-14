import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react"
import { EditorContent } from "@tiptap/react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { Textarea } from "@/app/components/ui/textarea"
import { cn } from "@/lib/utils"
import type { RecordCategory } from "../actions"
import type { CategoryMarkdownEditor } from "../hooks/useCategoryMarkdownEditor"
import { RecordToolbar } from "../[id]/components/RecordToolbar"

type Props = {
  category: RecordCategory
  canEdit: boolean
  editor: CategoryMarkdownEditor
}

const proseClass = "prose prose-sm max-w-none break-words dark:prose-invert [&>*:first-child]:mt-0 [&>*:last-child]:mb-0"

export function CategoryMarkdownTable({ category, canEdit, editor, hasRows, children }: Omit<Props, "category"> & {
  category?: RecordCategory
  hasRows: boolean
  children: ReactNode
}) {
  const markdown = category ? getCategoryMarkdown(category) : ""
  const hasNotes = !!category && (canEdit || !!markdown)
  const hideAtStart = hasNotes && hasRows && !markdown
  const categoryKey = category ? `${category.site_id}:${category.id}` : undefined
  const previousCategory = useRef<string | undefined>(undefined)
  const notesRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const isEditing = !!editor.current

  useLayoutEffect(() => {
    const body = listRef.current?.closest<HTMLElement>("[data-records-scrollport]")
    if (!body) return
    // Start at the rows; native scrolling back toward the top uncovers the notes.
    if (hideAtStart || !hasRows || previousCategory.current !== categoryKey) {
      body.scrollTop = hideAtStart ? notesRef.current?.offsetHeight ?? 0 : 0
    }
    previousCategory.current = categoryKey
  }, [categoryKey, hasRows, hideAtStart])

  useEffect(() => {
    const notes = notesRef.current
    const body = notes?.closest<HTMLElement>("[data-records-scrollport]")
    if (!hideAtStart || isEditing || !body || !notes) return

    const settleNotes = () => {
      if (notes.contains(document.activeElement)) return
      const edge = notes.offsetHeight
      const position = body.scrollTop
      // Only settle a partial reveal, not ordinary scrolling through the rows.
      if (position <= 0 || position >= edge) return
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      body.scrollTo({ top: position < edge / 2 ? 0 : edge, behavior: reducedMotion ? "instant" : "smooth" })
    }

    body.addEventListener("scrollend", settleNotes)
    return () => body.removeEventListener("scrollend", settleNotes)
  }, [categoryKey, hideAtStart, isEditing])

  return <>
    {category && hasNotes && (
      <div ref={notesRef} key={categoryKey} className="flow-root shrink-0 p-4 pb-0 md:p-8 md:pb-0">
        <CategoryMarkdown {...{ category, canEdit, editor }} />
      </div>
    )}
    {/* With few rows, the list still fills the scrollport so it can start past the notes. */}
    <div ref={listRef} className={cn("shrink-0 px-4 py-4 md:px-8 md:pb-8",
      hasNotes && !hideAtStart ? "md:pt-4" : "md:pt-8", hideAtStart && "min-h-full", !hasRows && "flex flex-1 flex-col")}>
      {children}
    </div>
  </>
}

function getCategoryMarkdown(category: RecordCategory) {
  return category.content_markdown?.trim() ? category.content_markdown : ""
}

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
  const markdown = getCategoryMarkdown(category)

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
    <section data-category-notes-editor aria-label="Category notes" className="min-h-10 min-w-0 space-y-2">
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