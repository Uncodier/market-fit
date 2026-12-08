import Link from "next/link"
import { getDemoRecords, demoRecordsReadOnly } from "@/lib/demo-data/records"
import { RecordBreadcrumbActions } from "./RecordBreadcrumbActions"

export function DemoRecordDetail({ id, siteId }: { id: string; siteId: string }) {
  const record = getDemoRecords(siteId).records.find(item => item.id === id)
  return <article className="mx-auto max-w-3xl space-y-5 p-8">
    <Link href="/records" className="text-sm underline">Back to records</Link>
    {record ? <>
      <RecordBreadcrumbActions recordId={id} siteId={siteId} isSaving={false} />
      <p className="text-sm text-muted-foreground">{record.category?.name} · {record.status}</p>
      <h1 className="text-3xl font-semibold">{record.title}</h1>
      {record.description && <p>{record.description}</p>}
      <dl className="space-y-3">{Object.entries(record.data).map(([name, value]) => <div key={name}>
        <dt className="text-sm capitalize text-muted-foreground">{name.replaceAll("_", " ")}</dt>
        <dd>{String(value)}</dd>
      </div>)}</dl>
      <p className="text-sm text-muted-foreground">{demoRecordsReadOnly}</p>
    </> : <h1>Record not found in this demo workspace.</h1>}
  </article>
}