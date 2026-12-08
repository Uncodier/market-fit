import { Badge } from '@/app/components/ui/badge'
import { FileText } from '@/app/components/ui/icons'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table'
import { useLocalization } from '@/app/context/LocalizationContext'
import type { Dossier, Scope } from './contract'

export type LocalDocument = Dossier['documents'][number] & { url: string; filename: string }
type DocumentTableProps =
  | { documents: LocalDocument[]; scope?: never }
  | { documents: Dossier['documents']; scope: Scope }

export function DocumentTable(props: DocumentTableProps) {
  const { t } = useLocalization()
  const text = (key: string) => t(`workforce.dossier.${key}`)
  const columns = [text('docLabel'), text('docType'), text('from'), text('until'), t('common.download')]
  const { scope } = props
  const rows = scope ? props.documents.map(doc => ({ ...doc, filename: undefined,
    url: `/hr/dossier/${scope.employee}/documents/${doc.id}?site=${scope.site}`,
  })) : props.documents

  return <div className="rounded-lg border border-border/70">
    <Table aria-label={text('documents')} className="min-w-[36rem] table-auto">
      <TableHeader className="bg-muted/40">
        <TableRow>{columns.map(title => <TableHead key={title} scope="col">{title}</TableHead>)}</TableRow>
      </TableHeader>
      <TableBody>
        {!rows.length ? <TableRow>
          <TableCell colSpan={columns.length} className="py-8 text-center text-muted-foreground">
            {text('noDocuments')}
          </TableCell>
        </TableRow> : rows.map(doc => <TableRow key={doc.id}>
          <TableCell>
            <span className="flex items-center gap-2 font-medium">
              <FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="break-all">{doc.label}</span>
            </span>
          </TableCell>
          <TableCell><Badge variant="outline">{text(doc.kind)}</Badge></TableCell>
          <TableCell className="whitespace-nowrap">{doc.from ?? '—'}</TableCell>
          <TableCell className="whitespace-nowrap">{doc.until ?? '—'}</TableCell>
          <TableCell>
            <a className="font-medium underline underline-offset-4"
              download={doc.filename ?? true}
              aria-label={t('workforce.dossier.download', { label: doc.label })}
              href={doc.url}>
              {t('common.download')}
            </a>
          </TableCell>
        </TableRow>)}
      </TableBody>
    </Table>
  </div>
}
