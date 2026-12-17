"use client"

import type { Editor } from "@tiptap/react"
import { EditorContent } from "@tiptap/react"
import { RecordDynamicForm } from "./RecordDynamicForm"
import type { RecordItem } from "../../actions"
import type { SaveRecordCategoryProperty } from "../../lib/category-property-change"

interface RecordDocumentViewProps {
  editor: Editor | null
  record: RecordItem
  title: string
  status: string
  formData: Record<string, any>
  relationsData: Record<string, any>
  onTitleChange: (value: string) => void
  onFieldChange: (field: string, value: any, type: "field" | "relation") => void
  onStatusChange: (value: string) => void
  onCategoryPropertyChange?: SaveRecordCategoryProperty
}

export function RecordDocumentView({
  editor,
  record,
  title,
  status,
  formData,
  relationsData,
  onTitleChange,
  onFieldChange,
  onStatusChange,
  onCategoryPropertyChange,
}: RecordDocumentViewProps) {
  const templateFields = record.category?.template_fields || []

  return (
    <div data-testid="record-document-scroll" className="relative h-full overflow-auto pt-[calc(var(--topbar-height,64px)+var(--workspace-header-height))] scroll-pt-[calc(var(--topbar-height,64px)+var(--workspace-header-height)+3.5rem)]">
      {/* Keep the floating selector's initial clearance inside the scroll area. */}
      <article className="mx-auto flex min-h-full w-full max-w-[49rem] flex-col gap-5 px-4 pb-4 pt-[4.5rem] md:px-8 md:pb-8 md:pt-20">
        <RecordDynamicForm
          fields={templateFields}
          formData={formData}
          relationsData={relationsData}
          title={title}
          status={status}
          record={record}
          onTitleChange={onTitleChange}
          onChange={onFieldChange}
          onStatusChange={onStatusChange}
          onCategoryPropertyChange={onCategoryPropertyChange}
        />
        <EditorContent editor={editor} className="flex min-h-32 min-w-0 flex-1 flex-col [overflow-wrap:anywhere] [&>.tiptap]:h-auto [&>.tiptap]:px-0 [&_.tiptap_p]:text-justify" />
      </article>
    </div>
  )
}
