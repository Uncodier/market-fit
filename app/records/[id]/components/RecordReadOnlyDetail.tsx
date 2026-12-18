import { useEffect, useState } from "react"
import { RecordMarkdownPreview } from "../../components/RecordMarkdownPreview"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { useLocalization } from "@/app/context/LocalizationContext"
import { resolveRelationsForSidebar, type RecordItem } from "../../actions"
import { buildPreviewRequests, fetchPreviewBatches } from "../../lib/entity-preview-request"
import { tableFilePreview } from "../../lib/table-media-preview"
import type { RecordDiagramDraft } from "../../lib/record-diagram"
import { recordOutputFields } from "../record-output-document"
import { RecordBreadcrumbActions } from "./RecordBreadcrumbActions"
import { RecordOutputActions } from "./RecordOutputActions"
import { RecordInsightProvider } from "./record-insight-context"

function Attachment({ value, label }: { value: string; label?: string }) {
  const file = tableFilePreview(value)
  return file ? <a href={file.src} target="_blank" rel="noopener noreferrer" className="text-primary underline">{label || file.name}</a> : <>{label || value}</>
}

export function RecordReadOnlyDetail({ record, diagram, canvasUnavailable }: {
  record: RecordItem; diagram: RecordDiagramDraft; canvasUnavailable: boolean
}) {
  const { t } = useLocalization()
  const [labels, setLabels] = useState<Record<string, string>>({})
  useEffect(() => {
    let active = true
    const requests = buildPreviewRequests(record.category?.template_fields ?? [], record.relations)
    if (requests.length) void fetchPreviewBatches(requests, record.site_id, resolveRelationsForSidebar)
      .then(values => { if (active) setLabels(values) }).catch(() => { /* Unreadable links have no label. */ })
    return () => { active = false }
  }, [record])
  const draft = { title: record.title, description: record.description ?? "", status: record.status, category: record.category?.name,
    fields: record.category?.template_fields ?? [], formData: record.data, relationsData: record.relations }
  const nodes = new Map(diagram.nodes.map(node => [node.id, node.title]))
  return <RecordInsightProvider visible={false} record={record} {...draft}>
    <RecordBreadcrumbActions recordId={record.id} siteId={record.site_id} category={record.category} isSaving={false} />
    <main className="mx-auto w-full max-w-[49rem] space-y-5 px-4 py-8 md:px-8">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-sm text-muted-foreground">{t("records.access.viewOnly")}</span>
        <RecordOutputActions draft={draft} pendingEdits={false} />
      </div>
      <h1 className="break-words text-3xl font-semibold">{draft.title}</h1>
      <Tabs defaultValue="document">
        <TabsList><TabsTrigger value="document">Document</TabsTrigger><TabsTrigger value="canvas">Canvas</TabsTrigger></TabsList>
        <TabsContent value="document" className="space-y-6 py-3">
          <p className="text-sm text-muted-foreground">{[draft.category, draft.status].filter(Boolean).join(" · ")}</p>
          <dl className="space-y-3">{recordOutputFields(draft, labels).map((field, index) => <div key={index}>
            <dt className="text-sm text-muted-foreground">{field.label}</dt>
            <dd className="whitespace-pre-wrap break-words"><Attachment value={field.value} /></dd>
          </div>)}</dl>
          <RecordMarkdownPreview markdown={draft.description} />
        </TabsContent>
        <TabsContent value="canvas" className="space-y-4 py-3">
          {canvasUnavailable ? <p role="alert">Canvas unavailable.</p> : <>
            {diagram.nodes.length === 0 && <p>No nodes yet.</p>}
            {diagram.nodes.map(node => <section key={node.id} className="rounded-md border p-4">
              <h2 className="mb-2 break-words font-semibold">{node.title}</h2><RecordMarkdownPreview markdown={node.content} />
              {node.metadata.attachments?.map(file => <p key={file.id} className="break-words text-sm"><Attachment value={file.url} label={file.name} /></p>)}
            </section>)}
            {diagram.edges.length > 0 && <ul className="list-inside list-disc">{diagram.edges.map(edge => <li key={edge.id}>
              {nodes.get(edge.source)} → {nodes.get(edge.target)} ({edge.label || edge.type.replaceAll("_", " ")})
            </li>)}</ul>}
          </>}
        </TabsContent>
      </Tabs>
    </main>
  </RecordInsightProvider>
}