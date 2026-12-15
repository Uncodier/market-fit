"use client"

import { useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Label } from '@/app/components/ui/label'
import { DialogBody, DialogFooter, DialogForm, DialogHeader, DialogTitle, DialogDescription } from '@/app/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/app/components/ui/select'
import type { CanvasListItem, CanvasReceipt } from '@/lib/canvas/contracts'
import { useLibraryCommand } from './use-library-command'

export type ProjectAction = { kind: 'new' } | { kind: 'rename' | 'clone' | 'archive' | 'unarchive'; item: CanvasListItem }
const presets = { Landscape: [1920,1080], Portrait: [1080,1920], Square: [1080,1080], Custom: null } as const
const verbs = { new: 'Create Canvas', rename: 'Rename Canvas', clone: 'Make a copy', archive: 'Archive Canvas', unarchive: 'Unarchive Canvas' }

export function CanvasProjectForm({ action, onCancel, onSaved, onReconciled }: {
  action: ProjectAction; onCancel: () => void; onSaved: (receipt: CanvasReceipt, title: string) => void; onReconciled?: (receipt: CanvasReceipt) => void
}) {
  const [title, setTitle] = useState(action.kind === 'new' ? '' : action.kind === 'clone' ? `${action.item.title} (copy)` : action.item.title)
  const [preset, setPreset] = useState<keyof typeof presets>('Landscape')
  const [size, setSize] = useState([1920, 1080])
  const [seconds, setSeconds] = useState(5)
  const cmd = useLibraryCommand(receipt => onSaved(receipt, title.trim()), onReconciled ?? onCancel)
  const archived = action.kind === 'archive' || action.kind === 'unarchive'
  return <DialogForm onSubmit={e => {
    e.preventDefault()
    void cmd.perform((api, key) => {
      if (action.kind === 'new') return api.createCanvas({ title: title.trim(), template: 'starter@1', width: size[0], height: size[1], duration_ms: Math.round(seconds * 1000), fps: 30 }, key)
      if (action.kind === 'clone') return api.cloneCanvas(action.item.id, action.item.head_version, title.trim(), key)
      const expected_version = action.item.head_version
      return api.commandCanvas(action.item.id, action.kind === 'rename' ? { action: 'rename', expected_version, title: title.trim() } : { action: action.kind, expected_version }, key)
    })
  }}>
    <DialogHeader><DialogTitle>{verbs[action.kind]}</DialogTitle><DialogDescription>{action.kind === 'new'
      ? 'Start with a background and an editable headline.' : action.kind === 'clone'
        ? `Copy revision ${action.item.head_version} into a separate project.` : action.kind === 'archive'
          ? `Move “${title}” out of the active collection. Its history is preserved.` : action.kind === 'unarchive'
            ? `Return “${title}” to the active collection.` : 'The new library title is saved as a revision.'}</DialogDescription></DialogHeader>
    <DialogBody className="space-y-4">
      <fieldset disabled={cmd.busy || !!cmd.unknown} className="space-y-4">
        {!archived && <div className="space-y-1"><Label htmlFor="cv-project-title">Title</Label><Input id="cv-project-title" autoFocus required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} placeholder="Spring launch" /></div>}
        {action.kind === 'new' && <>
          <Label htmlFor="cv-format">Stage format</Label>
          <Select value={preset} onValueChange={value => { const kind = value as keyof typeof presets; setPreset(kind); const dims = presets[kind]; if (dims) setSize([...dims]) }}>
            <SelectTrigger id="cv-format"><SelectValue /></SelectTrigger><SelectContent>{Object.keys(presets).map(key => <SelectItem key={key} value={key}>{key}</SelectItem>)}</SelectContent>
          </Select>
          <div className="grid grid-cols-2 gap-3">{['Width','Height'].map((label, i) => <label key={label} className="space-y-1 text-sm">{label} (px)<Input type="number" min={1} max={16384} required value={size[i] || ''} onChange={e => { setPreset('Custom'); setSize(old => old.map((v,j) => j === i ? Number(e.target.value) : v)) }} /></label>)}</div>
          <label className="block space-y-1 text-sm">Duration (seconds)<Input type="number" min={0.001} max={7200} step={0.001} required value={seconds || ''} onChange={e => setSeconds(Number(e.target.value))} /></label>
        </>}
      </fieldset>
      {cmd.error && <p role="alert" className="text-sm text-destructive">{cmd.error}</p>}
      {cmd.unknown && <p role="status" className="text-sm text-muted-foreground">Verify the previous Canvas operation before submitting a new one.</p>}
    </DialogBody>
    <DialogFooter><Button type="button" variant="outline" disabled={cmd.busy} onClick={onCancel}>Cancel</Button>
      {cmd.unknown && cmd.canRetry && <Button type="button" variant="outline" disabled={cmd.busy} onClick={() => void cmd.retrySame()}>Retry same change</Button>}
      {cmd.unknown ? <Button type="button" disabled={cmd.busy} onClick={() => void cmd.reconcile()}>Check save status</Button>
        : <Button type="submit" tint={action.kind === 'archive' ? 'destructive' : undefined} disabled={cmd.busy || !title.trim()} data-permission={action.kind === 'new' || action.kind === 'clone' ? 'insert' : archived ? 'delete' : 'update'}>{cmd.busy ? 'Saving…' : verbs[action.kind]}</Button>}
    </DialogFooter>
  </DialogForm>
}