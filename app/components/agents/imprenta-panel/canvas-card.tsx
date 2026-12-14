'use client'

import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import type { CanvasEditorHandle, CanvasEditorSelection } from '@/app/components/canvas/CanvasEditor'
import { useCanvasTransport } from '@/lib/canvas/transport/use-canvas-transport'
import { canvasResult, canvasTarget, type CanvasTarget } from '@/lib/canvas/node-binding'
import { receiptSchema, type CanvasReceipt } from '@/lib/canvas/contracts'
import type { ImprentaCanvasAssistantSlot } from './canvas-assistant-host'
import { useCanvasFeatures } from '@/app/canvas/use-canvas-features'
import { useScreenAssistantAccess } from '@/app/components/screen-assistant/use-screen-assistant-access'
import { boundSelection, type CanvasCardSession } from './canvas-card-session'
import { useCanvasBinding } from './use-canvas-binding'
import { useCardRunLock } from './use-card-run-lock'
import { CanvasRunUnknown, readRunLocator, runCanvasCard, type RunInput, type RunCheck } from './canvas-run'
import type { ImprentaNodeCardProps } from './card-types'

type Props = Pick<ImprentaNodeCardProps,'node'|'supabase'|'actions'|'activateEditor'|'promptDrafts'|'isActiveEditor'> & { canvasCards: CanvasCardSession; renderAssistant?: ImprentaCanvasAssistantSlot }
type Open = { id: string; base: number; epoch: number; pinned?: number; detail: 'compact'|'full' }
type Leave = { proceed: () => void; retain: boolean }
const CanvasEditor = lazy(() => import('@/app/components/canvas/CanvasEditor').then(m => ({default:m.CanvasEditor})))
const CanvasPicker = lazy(() => import('@/app/components/canvas/CanvasPicker').then(m => ({default:m.CanvasPicker})))
const ResultPreview = lazy(() => import('./canvas-result-preview').then(m => ({default:m.CanvasResultPreview})))

function time(ms = 0) { return `${String(Math.floor(ms / 60000)).padStart(2,'0')}:${((ms % 60000) / 1000).toFixed(3).padStart(6,'0')}` }

export function CanvasCard(props: Props) {
  const flags = useCanvasFeatures()
  const scope = useScreenAssistantAccess('contentCreator')
  if (!flags.editor || !props.canvasCards.accepts(props.node)) return <p role="status">Canvas unavailable</p>
  const assistant = !!scope && scope.actorId === props.canvasCards.actor && scope.siteId === props.node.site_id
  return <BoundCard {...props} key={`${props.canvasCards.actor}:${props.node.site_id}:${props.node.instance_id}:${props.node.id}`} assistant={assistant} />
}

function BoundCard(props: Props & { assistant: boolean }) {
  const { node, actions, canvasCards: store, assistant, activateEditor } = props
  const api = useCanvasTransport(), binding = useCanvasBinding(props)
  const rawTarget = node.settings?.canvas_target
  const target = useMemo(() => canvasTarget(rawTarget), [rawTarget]), result = canvasResult(node.result?.canvas)
  const hasResult = Object.keys(node.result ?? {}).length > 0
  const [picker, setPicker] = useState<'new'|'choose'|null>(null), [leave,setLeave] = useState<Leave|null>(null)
  const [open,setOpen] = useState<Open|null>(null), [live,setLive] = useState<CanvasEditorSelection|null>(null)
  const [error,setError] = useState(''), [answer,setAnswer] = useState(''), [busy,setBusy] = useState(false)
  const [,redraw] = useState(0), root = useRef<HTMLDivElement>(null), editor = useRef<CanvasEditorHandle>(null)
  const pending = useRef(false), acceptedBase = useRef(target), lastOwnBase = useRef(target?.base_version)
  const alive = useRef(true), retire = useRef(0), actor = store.actor!
  const canRun = useRef(assistant)
  const mounted = props.isActiveEditor && open && (open.pinned !== undefined ?
    open.id === result?.canvas_id && open.pinned === result?.version : open.id === target?.canvas_id) ? open : null
  const chip = mounted ? live : store.chips.get(node.id)
  const targetNow = () => canvasTarget(binding.latest.current.settings?.canvas_target)
  const ensure = () => binding.requireLive()
  const notify = (e: unknown) => { if (alive.current) setError(e instanceof Error ? e.message : 'Canvas unavailable.') }
  const ask = () => root.current?.closest('[data-imprenta-editable-node]')?.querySelector<HTMLTextAreaElement>('textarea[data-node-prompt]')?.focus()
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useLayoutEffect(() => { canRun.current = assistant }, [assistant])
  // Reset in render rather than painting an old object label or answer on a new target.
  const [hostId, setHostId] = useState(target?.canvas_id), [wasAllowed,setWasAllowed] = useState(assistant)
  if (hostId !== target?.canvas_id || wasAllowed !== assistant) {
    setHostId(target?.canvas_id); setAnswer(''); setWasAllowed(assistant)
    if (hostId !== target?.canvas_id) {
      setLive(null); setLeave(null)
      if (open && !open.pinned && open.id !== target?.canvas_id) setOpen(null)
    }
  }
  const priorId = useRef(target?.canvas_id)
  useLayoutEffect(() => {
    acceptedBase.current = target
    if (priorId.current !== target?.canvas_id) {
      if (!mounted) retire.current++
      priorId.current=target?.canvas_id;store.chips.delete(node.id)
    }
    if (mounted && !mounted.pinned && target && target.base_version !== lastOwnBase.current) {
      editor.current?.receiveReceipt({ saved:true, changed:true, canvas_id:target.canvas_id, version:target.base_version,
        editor_path:`/canvas/${target.canvas_id}?version=${target.base_version}` })
    }
  }, [mounted, node.id, store, target])

  function snapshot() {
    const selection = editor.current?.getSelection()
    if (!selection || !editor.current || !mounted) throw new Error('Select a visible Canvas object or clear the selection first.')
    return { selection, handle: editor.current, id: mounted.id, epoch: retire.current }
  }
  async function flush(frozen: ReturnType<typeof snapshot>) {
    const saved = await frozen.handle.flushSelection(frozen.selection)
    ensure()
    // onSaved synchronously registers each acknowledged revision with the same node barrier.
    await actions.waitForCanvasNode(node); ensure()
    const current = targetNow()
    if (frozen.epoch !== retire.current || !current || current.canvas_id !== frozen.id) throw new Error('The editor was retired.')
    return boundSelection(saved, current)
  }
  async function finishLeave(transition: Leave, discard = false) {
    try {
      if (discard) {
        if (!editor.current?.discard()) throw new Error('Resolve the pending save before discarding.')
        store.chips.delete(node.id)
      } else if (transition.retain && editor.current && !mounted?.pinned) {
        const handle = editor.current, wasDirty = handle.isDirty(), epoch = retire.current
        try {
          const saved = await flush(snapshot())
          if (saved.hint.selection.length) store.chips.set(node.id,saved); else store.chips.delete(node.id)
        } catch (e) {
          // A stale selection is optional when leaving a clean editor. Never
          // treat a failed draft save, or edits made during verification, as clean.
          if (wasDirty || handle.isDirty() || editor.current !== handle || retire.current !== epoch) throw e
          store.chips.delete(node.id)
        }
      } else if (editor.current?.isDirty()) { await editor.current.flush(); await actions.waitForCanvasNode(node) }
      ensure(); setLeave(null); setOpen(null); setLive(null); retire.current++; transition.proceed()
    } catch(e) { notify(e) }
  }
  function guard(proceed: () => void, retain: boolean) {
    if (pending.current) { setError('Wait for the pending command.'); return }
    if (!mounted) { proceed(); return }
    const transition = { proceed, retain }
    if (editor.current?.isDirty()) setLeave(transition); else void finishLeave(transition)
  }
  useLayoutEffect(() => mounted ? store.register(node.id, proceed => guard(proceed,true)) : undefined)
  function begin(id: string, version: number, pinned?: number, detail: Open['detail'] = 'compact') {
    setError(''); retire.current++; store.chips.delete(node.id); lastOwnBase.current = version
    activateEditor?.(node.id); setOpen({ id, base:version, epoch:retire.current, pinned, detail })
  }
  async function choose(next: CanvasTarget | null) {
    if (pending.current) return
    const before = targetNow()
    pending.current = true; setBusy(true)
    try {
      setError(''); await binding.persist(before,next); ensure(); store.chips.delete(node.id); setAnswer('')
      if (next) begin(next.canvas_id,next.base_version); else setOpen(null)
    } catch(e) { notify(e) } finally {pending.current=false;if(alive.current)setBusy(false)}
  }
  function saved(receipt: CanvasReceipt) {
    const prior = acceptedBase.current
    if (!alive.current || !mounted || mounted.pinned || !prior || prior.canvas_id !== receipt.canvas_id || receipt.version <= prior.base_version) return
    const next = { canvas_id:prior.canvas_id, base_version:receipt.version }
    lastOwnBase.current = receipt.version; acceptedBase.current = next
    void binding.persist(prior,next).catch(notify)
  }
  async function latest(detail: Open['detail'] = 'compact') {
    const id = result?.canvas_id
    if (!id || pending.current) return
    pending.current = true; setBusy(true); setError('')
    const before = targetNow()
    try {
      const snap = await api.getCanvas(id); ensure()
      if (!snap.permissions.edit || snap.archived_at) throw new Error('Canvas unavailable.')
      const current = canvasResult(binding.latest.current.result?.canvas)
      if (current?.canvas_id !== id || current.version !== result?.version) throw new Error('The Canvas result changed. Open the current result.')
      await binding.persist(before, { canvas_id:snap.id,base_version:snap.head_version }); ensure()
      begin(id,snap.head_version,undefined,detail)
    } catch(e) { notify(e) } finally { pending.current=false; if(alive.current)setBusy(false) }
  }
  const hostEpoch = mounted?.epoch
  const paneAllowed = !!(mounted?.detail === 'full' && assistant && target?.canvas_id === mounted.id &&
    (!mounted.pinned || mounted.pinned === target.base_version))
  const paneVisible = useRef(paneAllowed)
  useLayoutEffect(() => { paneVisible.current = paneAllowed }, [paneAllowed])
  async function freezeBeforeSend() {
    ensure()
    if (retire.current !== hostEpoch) throw new Error('The card changed. Select the object again.')
    if (!canRun.current || !paneAllowed || !paneVisible.current) throw new Error('Assistant unavailable.')
    const frozen = await flush(snapshot())
    if (!canRun.current || !paneVisible.current) throw new Error('Assistant unavailable.')
    return frozen
  }
  function paneReceipt(value: CanvasReceipt, expectedBaseVersion?: number) {
    const checked = receiptSchema.safeParse(value)
    if (retire.current !== hostEpoch || !alive.current || !canRun.current || !mounted || mounted.pinned || !checked.success || checked.data.canvas_id !== mounted.id ||
        targetNow()?.canvas_id !== mounted.id || !expectedBaseVersion || targetNow()?.base_version !== expectedBaseVersion) return
    const r = checked.data
    editor.current?.receiveReceipt(r)
    // Do not promote a dirty draft. Its editor exposes compare/reload/save-as-copy.
    if (!editor.current?.isDirty()) saved(r)
  }
  const lockKey = `canvas:card:run:${actor}:${node.site_id}:${node.instance_id}:${node.id}`
  const { awaitingStatus, notifyLock } = useCardRunLock(lockKey)
  function settle(requestId: string) {
    const stored = readRunLocator(lockKey)
    if ((typeof stored === 'string' ? stored : stored?.request_id) === requestId) {
      sessionStorage.removeItem(lockKey); notifyLock()
    }
  }
  async function run(statusOnly = false) {
    if (!assistant || (!statusOnly && (!target || hasResult)) || pending.current || !store.accepts(node)) return
    const epoch = retire.current, message = props.promptDrafts?.get(node.id) ?? node.prompt?.text
    pending.current = true; setBusy(true); setError(''); setAnswer('')
    let requestId: string | undefined
    try {
      const stored = readRunLocator(lockKey)
      const scope = { site_id:node.site_id, instance_id:node.instance_id, instance_node_id:node.id }
      let input: RunInput | RunCheck
      if (statusOnly) {
        if (!stored) throw new CanvasRunUnknown()
        requestId = typeof stored === 'string' ? stored : stored.request_id
        input = { ...scope, request_id:requestId, original:stored }
      } else {
        if (stored) throw new CanvasRunUnknown()
        if (typeof message !== 'string' || !message.trim()) throw new Error('Enter a prompt before running.')
        const hint = mounted ? (await flush(snapshot())).hint : store.captureClosed(node)
        const current = await actions.waitForCanvasNode(node); ensure()
        const persisted = targetNow()
        if (!canRun.current || epoch !== retire.current || !persisted || hint.resource.kind !== 'canvas' || persisted.canvas_id !== hint.resource.id ||
            persisted.base_version !== hint.resource.version || (props.promptDrafts?.get(node.id) ?? current.prompt?.text) !== message) throw new Error('Card changed before admission. Review the prompt and Canvas.')
        requestId = crypto.randomUUID()
        sessionStorage.setItem(lockKey,JSON.stringify({request_id:requestId,canvas_id:persisted.canvas_id,base_version:persisted.base_version}))
        notifyLock(); input = { ...scope,message,screen_context:hint,request_id:requestId }
      }
      const response = await runCanvasCard(input, actor), resource = response.resource
      // A retired host cannot consume another mount's recovery locator.
      if (!alive.current || epoch !== retire.current || !canRun.current) return
      if (response.superseded) { settle(requestId); setError('The original run finished, but the card changed. No result was attached.'); return }
      if (targetNow()?.canvas_id !== resource.id) { settle(requestId); return }
      if (response.receipt) {
        const r = response.receipt
        if (targetNow()?.base_version === resource.version || targetNow()?.base_version === r.version) editor.current?.receiveReceipt(r)
        const next = { canvas_id:r.canvas_id, base_version:r.version }
        // A clean editor can give way to the saved preview. Never dismiss edits
        // the user started while the assistant was working.
        if (mounted && !editor.current?.isDirty()) { setOpen(null); setLive(null); retire.current++ }
        actions.setNodes(prev => prev.map(n => n.id===node.id && n.instance_id===node.instance_id && n.site_id===node.site_id && n.type===node.type &&
          n.settings?.canvas_target?.canvas_id===resource.id && n.settings.canvas_target?.base_version===resource.version && !Object.keys(n.result ?? {}).length ?
          { ...n,status:'completed',result:{canvas:{canvas_id:r.canvas_id,version:r.version}},settings:{...n.settings,canvas_target:next} } : n))
      }
      settle(requestId)
      setAnswer(response.text || (statusOnly && !response.receipt ? 'The original run finished without a Canvas result.' : ''))
    } catch(e) {
      if (!statusOnly && requestId && !(e instanceof CanvasRunUnknown)) settle(requestId)
      notify(e)
    } finally { pending.current=false; if (alive.current) setBusy(false) }
  }
  const showPicker = (kind: 'new'|'choose') => guard(()=>setPicker(kind),false)
  const Assistant = props.renderAssistant
  const editorSurface = mounted && <Suspense fallback={<p>Loading editor…</p>}><CanvasEditor ref={editor} canvasId={mounted.id}
    initialHeadVersion={mounted.base} version={mounted.pinned} surface="embedded" detail={mounted.detail}
    onSelectionChange={setLive} onSaved={saved} onEditMode={()=>setOpen({...mounted,detail:'full'})}
    onClose={mounted.detail==='full'?()=>setOpen({...mounted,detail:'compact'}):undefined}
    onOpenCopy={r=>void choose({canvas_id:r.canvas_id,base_version:r.version})} onEditLatest={result?()=>void latest():undefined}/></Suspense>
  return <div ref={root} className="space-y-2" onMouseDown={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()}>
    {!mounted && result && <Suspense fallback={<p role="status">Loading Canvas preview…</p>}>
      <ResultPreview key={`${result.canvas_id}:${result.version}`} id={result.canvas_id} version={result.version}/>
    </Suspense>}
    <div className="flex flex-wrap gap-1">
      {!hasResult && <><Button size="sm" variant="outline" disabled={busy} onClick={()=>showPicker('choose')}>Choose canvas</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={()=>showPicker('new')}>New canvas</Button></>}
      {target && !hasResult && <Button size="sm" variant="ghost" disabled={busy} onClick={()=>guard(()=>void choose(null),false)}>Clear target</Button>}
      {target && !mounted && !hasResult && <Button size="sm" disabled={busy} onClick={()=>guard(()=>begin(target.canvas_id,target.base_version),false)}>Quick edit · v{target.base_version}</Button>}
      {result && <Button size="sm" onClick={()=>guard(()=>begin(result.canvas_id,result.version,result.version),false)}>Open result · v{result.version}</Button>}
      {result && !mounted && <Button size="sm" title="Edit the latest version of this Canvas" disabled={busy} onClick={()=>void latest('full')}>Edit</Button>}
      {hasResult && !result && <p role="status">Canvas result unavailable. Duplicate the card to choose another target.</p>}
    </div>
    {picker && <Suspense fallback={<p>Loading picker…</p>}><CanvasPicker open initialAction={picker==='new'?'new':undefined} onOpenChange={v=>{if(!v)setPicker(null)}}
      onSelect={item=>void choose({ canvas_id:item.canvasId, base_version:item.version })}/></Suspense>}
    {mounted && <div className={mounted.detail==='full'?'relative z-30 w-[min(1040px,90vw)] rounded-xl border bg-background p-2 shadow-lg':''}>
      {Assistant ? <Assistant enabled={paneAllowed} detail={mounted.detail} actorId={actor} siteId={node.site_id} instanceId={node.instance_id}
        instanceNodeId={node.id} canvasId={mounted.id} readOnly={mounted.pinned!==undefined} selection={live}
        freezeBeforeSend={freezeBeforeSend} onReceipt={paneReceipt}>{editorSurface}</Assistant> : editorSurface}
      <Button size="sm" variant="ghost" onClick={()=>activateEditor?.(null)}>Close Canvas</Button>
    </div>}
    {leave && <div role="alertdialog" aria-label="Unsaved Canvas changes" className="space-y-2 rounded-lg border p-2"><p>Resolve the Canvas draft before leaving.</p>
      <Button size="sm" onClick={()=>void finishLeave(leave)}>Save and continue</Button><Button size="sm" variant="outline" onClick={()=>void finishLeave(leave,true)}>Discard and continue</Button>
      <Button size="sm" variant="ghost" onClick={()=>setLeave(null)}>Cancel</Button></div>}
    {!hasResult && !target && <p className="text-xs text-muted-foreground">Create a new Canvas or choose one to use for this prompt.</p>}
    {!hasResult && target && <><p className="text-xs" aria-live="polite">{chip?.hint.selection.length ? `Using selection: ${chip.label ?? 'Selected object'} · ${time(chip.hint.view.playhead_ms)}` : 'Target: whole Canvas'}</p>
      {chip?.hint.selection.length ? <Button size="sm" variant="ghost" onClick={()=>{editor.current?.clearSelection();store.chips.delete(node.id);redraw(n=>n+1)}}>Clear selection</Button> : null}
      {assistant ? <><Button size="sm" variant="outline" onClick={ask}>Ask node</Button> <Button size="sm" disabled={busy || awaitingStatus || node.status==='running'} onClick={()=>void run()}>{busy?'Working…':'Generate canvas'}</Button></> : <p className="text-xs text-muted-foreground">Canvas generation requires assistant access.</p>}
    </>}
    {assistant && awaitingStatus && <Button size="sm" variant="outline" disabled={busy} onClick={()=>void run(true)}>Check run status</Button>}
    {error && <p role="alert" className="text-sm">{error}</p>}{assistant && answer && <p role="status" className="whitespace-pre-wrap text-sm">{answer}</p>}
  </div>
}