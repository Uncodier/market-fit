'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CanvasLibraryView } from '@/app/components/canvas/library/CanvasLibraryView'
import type { ProjectAction } from '@/app/components/canvas/library/CanvasProjectForm'
import { Button } from '@/app/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogForm, DialogHeader, DialogTitle } from '@/app/components/ui/dialog'
import { Input } from '@/app/components/ui/input'
import { Label } from '@/app/components/ui/label'
import { CanvasPoster } from './CanvasPoster'
import { getDemoCanvasTransport, listDemoCanvasItems } from './store'
import type { DemoCanvas } from './fixtures'

const labels = { new: 'Create Canvas', rename: 'Rename Canvas', clone: 'Make a copy', archive: 'Archive Canvas', unarchive: 'Unarchive Canvas' }

function DemoActionForm({ action, cancel, save }: { action: ProjectAction; cancel: () => void; save: (title: string) => Promise<void> }) {
  const [title, setTitle] = useState(action.kind === 'new' ? '' : action.kind === 'clone' ? `${action.item.title} (copy)` : action.item.title)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const pending = useRef(false)
  const move = action.kind === 'archive' || action.kind === 'unarchive'
  return <DialogForm onSubmit={async e => {
    e.preventDefault(); if (!title.trim() || pending.current) return
    pending.current = true; setBusy(true); setError('')
    try { await save(title.trim()) } catch { setError('Could not save this composition in this tab.') }
    finally { pending.current = false; setBusy(false) }
  }}>
    <DialogHeader><DialogTitle>{labels[action.kind]}</DialogTitle><DialogDescription>{move
      ? `Move “${title}” to the ${action.kind === 'archive' ? 'archived' : 'active'} collection?`
      : 'Choose a title for this canvas.'}</DialogDescription></DialogHeader>
    {!move && <DialogBody><Label htmlFor="sample-canvas-title">Title</Label>
      <Input id="sample-canvas-title" value={title} maxLength={200} required autoFocus onChange={e => setTitle(e.target.value)} /></DialogBody>}
    {error && <p role="alert">{error}</p>}
    <DialogFooter><Button variant="outline" type="button" disabled={busy} onClick={cancel}>Cancel</Button>
      <Button type="submit" data-permission="allow" disabled={busy || !title.trim()}>{labels[action.kind]}</Button></DialogFooter>
  </DialogForm>
}

export function DemoCanvasCollection({ siteId }: { siteId: string }) {
  const router = useRouter()
  const [items, setItems] = useState<DemoCanvas[]>([])
  const [ready, setReady] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'active' | 'archived'>('active')
  const [action, setAction] = useState<ProjectAction | null>(null)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    const refresh = () => {
      try { setItems(listDemoCanvasItems(siteId)); setLoadError('') }
      catch { setItems([]); setLoadError('Could not read this tab’s saved compositions.') }
      setReady(true)
    }
    refresh(); window.addEventListener('pageshow', refresh)
    return () => { mounted.current = false; window.removeEventListener('pageshow', refresh) }
  }, [siteId])
  const open = (id: string) => router.push(`/canvas/${id}`)
  const save = async (title: string) => {
    if (!action) return
    const api = getDemoCanvasTransport(siteId), key = api.newCanvasOperationId()
    const receipt = action.kind === 'new' ? await api.createCanvas({title,template:'starter@1',width:1920,height:1080,duration_ms:5000,fps:30},key)
      : action.kind === 'clone' ? await api.cloneCanvas(action.item.id,action.item.head_version,title,key)
      : await api.commandCanvas(action.item.id,action.kind === 'rename' ? {action:'rename',title,expected_version:action.item.head_version}
        : {action:action.kind,expected_version:action.item.head_version},key)
    if (!mounted.current) return
    setItems(listDemoCanvasItems(siteId)); setAction(null)
    if (action.kind === 'new' || action.kind === 'clone') { setStatus('active'); setQuery(''); open(receipt.canvas_id) }
  }
  return <>
    <CanvasLibraryView items={items.filter(item => !!item.archived_at === (status === 'archived') && item.title.toLowerCase().includes(query.trim().toLowerCase()))}
      loading={!ready} error={loadError} query={query} onQueryChange={setQuery} status={status} onStatusChange={setStatus} canCreate={ready && !loadError} canEdit canArchive
      onAction={setAction} onChoose={row => open(row.id)} renderPreview={row => {
        const canvas = items.find(item => item.id === row.id)
        return canvas && <CanvasPoster canvas={canvas} />
      }} />
    <Dialog open={!!action} onOpenChange={visible => { if (!visible) setAction(null) }}>
      {action && <DialogContent><DemoActionForm action={action} save={save} cancel={() => setAction(null)} /></DialogContent>}
    </Dialog>
  </>
}
