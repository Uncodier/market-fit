import { NavigationLink } from "@/app/components/navigation/NavigationLink"
import { getDemoRecords } from "@/lib/demo-data/records"
import { RecordBreadcrumbActions } from "./RecordBreadcrumbActions"
import styles from "./record-dynamic-form.module.css"

function DemoProperty({ label, value }: { label: string; value: string }) {
  return <div className={styles.row}>
    <dt className="py-1.5 text-right text-sm capitalize text-muted-foreground">{label}</dt>
    <dd className={`min-w-0 whitespace-pre-wrap py-1.5 [overflow-wrap:anywhere] ${styles.propertyText}`}>{value}</dd>
  </div>
}

export function DemoRecordDetail({ id, siteId }: { id: string; siteId: string }) {
  const record = getDemoRecords(siteId).records.find(item => item.id === id)
  return <article className="mx-auto w-full max-w-[49rem] space-y-5 px-4 py-8 md:px-8">
    {record ? <>
      <RecordBreadcrumbActions recordId={id} siteId={siteId} isSaving={false} category={record.category} />
      <div className={`${styles.form} border-b border-border/30 pb-4`}>
        <h1 className={`${styles.title} mb-5 [overflow-wrap:anywhere]`}>{record.title}</h1>
        <dl className={styles.fields}>
          <DemoProperty label="Status" value={record.status} />
          {record.category && <DemoProperty label="Category" value={record.category.name} />}
          {Object.entries(record.data).map(([name, value]) => (
            <DemoProperty key={name} label={name.replaceAll("_", " ")} value={String(value)} />
          ))}
        </dl>
      </div>
      {record.description && <p className="whitespace-pre-wrap text-justify [overflow-wrap:anywhere]">{record.description}</p>}
    </> : <h1>Record not found in this demo workspace.</h1>}
    <NavigationLink href="/records" className="inline-block text-sm underline">Back to records</NavigationLink>
  </article>
}