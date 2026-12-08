'use client'

import { useEffect, useRef, useState } from 'react'
import { SectionCard, SectionCardContent, SectionCardHeader } from '@/app/components/ui/section-card'
import { useLocalization } from '@/app/context/LocalizationContext'
import { DocumentTable, type LocalDocument } from '@/app/hr/dossier/document-table'
import { PdfEditor } from '@/app/hr/dossier/dossier-forms'
import { documentKind, label, maxPdfBytes } from '@/app/hr/dossier/contract'

const maxDocuments = 20

export function DemoDocuments({ active }: { active: boolean }) {
  const { t } = useLocalization()
  const [documents, setDocuments] = useState<LocalDocument[]>([])
  const [hasError, setHasError] = useState(false)
  const urls = useRef(new Set<string>())
  useEffect(() => {
    const current = urls.current
    return () => { current.forEach(url => URL.revokeObjectURL(url)); current.clear() }
  }, [])

  async function addDocument(data: FormData) {
    const file = data.get('file'), name = label.safeParse(data.get('label')), kind = documentKind.safeParse(data.get('kind'))
    const from = String(data.get('from') || ''), until = String(data.get('until') || '')
    if (urls.current.size >= maxDocuments || !name.success || !kind.success || (from && until && from > until) ||
      !(file instanceof File) || file.type !== 'application/pdf' || !file.size || file.size > maxPdfBytes) {
      setHasError(true)
      return false
    }

    try {
      const url = URL.createObjectURL(file)
      urls.current.add(url)
      setDocuments(current => [...current, { id: url, url, filename: file.name, label: name.data, kind: kind.data, from: from || null, until: until || null }])
      setHasError(false)
      return true
    } catch {
      setHasError(true)
      return false
    }
  }

  const description = t('workforce.employee.documentsPreview')
  return <SectionCard>
    <SectionCardHeader title={t('workforce.dossier.documents')} description={description} className="flex-wrap items-center"
      actions={active && documents.length < maxDocuments && <PdfEditor busy={false} description={description}
        error={hasError ? t('workforce.employee.documentsPreviewError') : undefined} onSubmit={addDocument} />} />
    <SectionCardContent>
      <DocumentTable documents={documents} />
      {documents.length >= maxDocuments && <p role="status" className="text-sm text-muted-foreground">{t('workforce.employee.documentsPreviewLimit')}</p>}
    </SectionCardContent>
  </SectionCard>
}