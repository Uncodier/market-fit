'use client'

import { useRef, useState, type ReactElement, type ReactNode } from 'react'
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogForm, DialogHeader, DialogTitle, DialogTrigger } from '@/app/components/ui/dialog'
import { Loader2 } from '@/app/components/ui/icons'
import { Button } from '@/app/components/ui/button'
import { useLocalization } from '@/app/context/LocalizationContext'

/** A single, independently validated form. Mutations only run on explicit submit. */
export function PayrollActionDialog({ title, description, action = title, disabled, children, submit, failure, wide, trigger }: {
  title: string; description: string; action?: string; disabled?: boolean; children?: ReactNode
  submit: (data: FormData) => Promise<void>; failure: string; wide?: boolean; trigger?: ReactElement
}) {
  const { t } = useLocalization()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const pending = useRef(false)
  return <Dialog open={open} onOpenChange={next => { if (!pending.current) { setOpen(next); setError(false) } }}>
    <DialogTrigger asChild>{trigger ?? <Button type="button" variant="outline" disabled={disabled}>{title}</Button>}</DialogTrigger>
    <DialogContent size={wide ? 'lg' : 'md'} busy={busy}>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      <DialogForm aria-busy={busy} onSubmit={async event => {
        event.preventDefault(); event.stopPropagation()
        if (pending.current || disabled) return
        const data = new FormData(event.currentTarget)
        pending.current = true; setBusy(true); setError(false)
        try { await submit(data); setOpen(false) }
        catch { setError(true) }
        finally { pending.current = false; setBusy(false) }
      }}>
        <DialogBody><fieldset className={wide ? 'grid gap-3 sm:grid-cols-2' : 'grid gap-3'} disabled={busy}>{children}</fieldset>
          {error && <p className="mt-3 text-sm text-destructive" role="alert">{failure}</p>}
        </DialogBody>
        <DialogFooter><DialogClose asChild><Button type="button" variant="outline" disabled={busy}>{t('common.cancel')}</Button></DialogClose>
          <Button type="submit" disabled={busy || disabled}>{busy && <Loader2 className="mr-2 motion-reduce:animate-none" size={16}/>} {action}</Button></DialogFooter>
      </DialogForm>
    </DialogContent>
  </Dialog>
}
