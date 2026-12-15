'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { ConfirmDialog } from '@/app/components/ui/confirm-dialog'
import { Plus } from '@/app/components/ui/icons'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { paneControlClassName } from './pane-control-styles'

export type StartInstance = (isCurrent: () => boolean) => boolean | Promise<boolean>

export function NewInstanceButton({ start, hasDraft, disabled, preview = false, onCreatingChange }: {
  start: StartInstance; hasDraft?: () => boolean; disabled?: boolean; preview?: boolean; onCreatingChange?: (creating: boolean) => void
}) {
  const [creating, setCreating] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const mounted = useRef(false), pending = useRef(false)
  const label = preview ? 'New demo conversation' : 'New instance'
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  async function create() {
    if (disabled || pending.current || !mounted.current) return
    pending.current = true
    setCreating(true)
    onCreatingChange?.(true)
    try {
      if (!await start(() => mounted.current) && mounted.current) toast.error('Could not confirm the new instance. Check Robots before trying again.')
    } catch {
      if (mounted.current) toast.error('Could not confirm the new instance. Check Robots before trying again.')
    } finally {
      pending.current = false
      if (mounted.current) { setCreating(false); setConfirm(false); onCreatingChange?.(false) }
    }
  }

  return <>
    <Button type="button" size="icon" variant="ghost" disabled={disabled || creating}
      aria-label={label} title={label} aria-busy={creating || undefined}
      className={cn(paneControlClassName, 'right-1')}
      onClick={() => hasDraft?.() ? setConfirm(true) : void create()}>
      <Plus size={17} aria-hidden />
    </Button>
    {confirm && <ConfirmDialog open={confirm} onOpenChange={setConfirm} loading={creating}
      title="Start a new instance?" confirmLabel="Create instance"
      description="Your current instance will not be deleted. The unsent draft will not carry over."
      onConfirm={create} />}
  </>
}