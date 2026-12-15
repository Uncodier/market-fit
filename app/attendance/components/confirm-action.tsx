'use client'

import { useState, type ReactElement } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import { AlertDialog, AlertDialogContent, AlertDialogTrigger, AlertDialogHeader, AlertDialogFooter, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel } from '@/app/components/ui/alert-dialog'
import { Button } from '@/app/components/ui/button'

export function ConfirmAction({ trigger, label, description, destructive, onConfirm }: {
  trigger: ReactElement; label: string; description: string; destructive?: boolean; onConfirm: () => Promise<void>
}) {
  const { t } = useLocalization()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  async function submit() {
    if (busy) return
    setBusy(true)
    // The caller reports the actual server outcome outside the confirmation.
    try { await onConfirm(); setOpen(false) } finally { setBusy(false) }
  }
  return <AlertDialog open={open} onOpenChange={next => { if (!busy) setOpen(next) }}>
    <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
    <AlertDialogContent busy={busy} aria-busy={busy}>
      <AlertDialogHeader><AlertDialogTitle>{label}</AlertDialogTitle><AlertDialogDescription>{description}</AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter><AlertDialogCancel disabled={busy}>{t('common.cancel')}</AlertDialogCancel>
        <Button type="button" disabled={busy} tint={destructive ? 'destructive' : undefined} onClick={() => void submit()}>{label}</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
}