import { useEffect, useState } from 'react'
import { Badge } from '@/app/components/ui/badge'
import { Button } from '@/app/components/ui/button'
import { useLocalization } from '@/app/context/LocalizationContext'
import type { SelectedCopy } from './useCopyDraft'

export function WhatsAppCopyNotice({ siteId, copy, exact, markers, onRestore, disabled }: {
  siteId: string; copy: SelectedCopy; exact: boolean; markers: boolean; onRestore: () => void; disabled: boolean
}) {
  const { t } = useLocalization()
  const [approval, setApproval] = useState<'checking' | 'approved' | 'unverified' | 'missing'>('checking')
  useEffect(() => {
    let active = true
    import('@/app/copywriting/actions').then(({ getCopyTemplateApproval }) => getCopyTemplateApproval(siteId, copy.id, copy.content))
      .then(result => { if (active) setApproval(result) })
      .catch(() => { if (active) setApproval('unverified') })
    return () => { active = false }
  }, [siteId, copy])
  const chip = !exact || approval === 'missing' ? 'required' : approval
  const hint = !exact ? 'editedHint' : approval === 'approved' ? 'approvedHint' : 'missingHint'
  return <div role="status" className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-2 pb-2 text-xs text-muted-foreground">
    <Badge variant={chip === 'approved' ? 'success' : 'outline'}>{t(`chat.copy.${chip}`)}</Badge>
    <span>{t(`chat.copy.${hint}`)}{markers && ` ${t('chat.copy.whatsappTokens')}`}</span>
    {!exact && <Button type="button" variant="link" size="sm" disabled={disabled} onClick={onRestore}
      className="pointer-events-auto h-auto px-0 py-1 text-xs">{t('chat.copy.restore')}</Button>}
  </div>
}