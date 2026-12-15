import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { Textarea } from '@/app/components/ui/textarea'
import { ChevronLeft } from '@/app/components/ui/icons'
import { ScriptViewport } from '@/app/teleprompter/ScriptViewport'
import { defaultSettings } from '@/app/teleprompter/SettingsPanel'
import { usePlayback } from '@/app/teleprompter/use-playback'
import { useRecording } from '@/app/teleprompter/use-recording'
import { maxCanvasVideoBytes, type CanvasBinAsset } from '@/lib/canvas/source-formats'
import { binAsset, catalogRoot } from './asset-catalog'
import { saveDemoRecording } from '@/app/canvas/demo/recorded-media'
import type { RecordingKind } from './shelf-drag'

type Take = { file: File; durationMs: number; key: string; preview: string; asset?: CanvasBinAsset }
const formats = { audio: ['audio/webm', 'audio/mp4', 'audio/ogg'], video: ['video/webm', 'video/mp4'] }

export function RecordCanvasMedia({ kind, target, onInsert, onClose }: {
  kind: RecordingKind; target: { site: string; actor: string } | { demoSite: string }
  onInsert: (asset: CanvasBinAsset, durationMs: number) => void; onClose: () => void
}) {
  const titleId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])
  const [script, setScript] = useState(''), [take, setTake] = useState<Take>()
  const [saving, setSaving] = useState(false), [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const preview = take?.preview
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const playback = usePlayback(script.match(/\S+/g)?.length ?? 0, defaultSettings.scrollSpeed)
  const recording = useRecording(kind === 'audio' ? 'audio' : 'video-audio', kind, 'canvas', undefined, playback.startScrolling, {
    mimeTypes: formats[kind], maxBytes: kind === 'video' ? maxCanvasVideoBytes : 16 * 1024 * 1024,
    onCaptured(file, durationMs) { setTake({ file, durationMs, key: crypto.randomUUID(), preview: URL.createObjectURL(file) }) },
  })
  const capturing = recording.isStarting || recording.isRecording

  async function save() {
    if (!take || request.current) return
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort('timeout'), 120_000)
    request.current = controller
    setSaving(true); setError('')
    try {
      let asset = take.asset
      if (!asset && 'demoSite' in target) {
        asset = await saveDemoRecording(target.demoSite, take.key, take.file, kind)
      } else if (!asset && 'actor' in target) {
        const response = await fetch(catalogRoot, {
          method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', body: take.file,
          headers: { 'Content-Type': take.file.type, 'X-Canvas-Filename': encodeURIComponent(take.file.name), 'Idempotency-Key': take.key,
            'X-Canvas-Expected-Site': target.site, 'X-Canvas-Expected-Actor': target.actor },
          signal: controller.signal,
        })
        if (response.status === 413) throw new Error('This take is too large for the upload endpoint. Record a shorter take.')
        if (response.status === 415 || response.status === 422) throw new Error('This recording format could not be accepted. Record a new take or upload a supported file.')
        if (!response.ok) throw new Error(response.status === 403 ? 'You do not have permission to save recordings in this workspace.' : 'Could not confirm the upload. Retry this take.')
        asset = binAsset.parse(await response.json())
        if (asset.id !== take.key || asset.kind !== kind) throw new Error('The saved asset does not match this recording.')
      }
      if (controller.signal.aborted) throw new Error('Upload interrupted.')
      if (!asset) throw new Error('Could not save the recording.')
      setTake({ ...take, asset })
      onInsert(asset, take.durationMs)
      onClose()
    } catch (cause) {
      if (controller.signal.reason === 'timeout') setError('Could not confirm the upload. Retry this take.')
      else if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not save the recording.')
    } finally {
      clearTimeout(timeout)
      if (!controller.signal.aborted || controller.signal.reason === 'timeout') { request.current = null; setSaving(false) }
    }
  }

  return <section aria-labelledby={titleId} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto bg-background text-foreground">
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b p-3 sm:px-5">
      <Button type="button" size="sm" variant="outline" disabled={saving || capturing} onClick={onClose}>
        <ChevronLeft size={16} />Back to Canvas
      </Button>
      <h2 ref={heading} tabIndex={-1} id={titleId} className="text-lg font-semibold">Teleprompter · New {kind}</h2>
    </header>
    <div className="flex flex-1 flex-col gap-3 p-3 sm:p-5">
      <p className="text-sm text-muted-foreground">{'demoSite' in target ? 'Your recording stays in this browser and is added to this Canvas when you save.' : 'Save your take to add it to this Canvas.'}</p>
      <div className="flex flex-1 flex-col gap-3">
        {!take && <>
          {!capturing && <Textarea aria-label="Teleprompter script" placeholder="Paste or write your script…" value={script} maxLength={20000} onChange={event => setScript(event.target.value)} />}
          <div className="h-[clamp(10rem,36dvh,30rem)] overflow-hidden rounded-lg bg-black">
            <ScriptViewport scrollContainerRef={playback.scrollContainerRef} settings={{ ...defaultSettings, padding: 20 }} text={script} viewportHalf="clamp(5rem,18dvh,15rem)" />
          </div>
        </>}
        {recording.stream && kind === 'video' && <LiveCamera stream={recording.stream} />}
        {take && preview && (kind === 'video' ? <video className="max-h-[50dvh] w-full rounded-lg bg-black" aria-label="Recorded video" controls playsInline src={preview} />
          : <audio className="w-full max-w-xl" aria-label="Recorded audio" controls src={preview} />)}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
        {!take && script.trim() && <Button type="button" size="sm" variant="outline" onClick={playback.toggleScrolling}>{playback.isScrolling ? 'Pause script' : 'Play script'}</Button>}
        {take ? <>
          {!take.asset && <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => { setTake(undefined); setError(''); playback.resetScroll() }}>Record again</Button>}
          <Button type="button" size="sm" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : take.asset ? 'Add to timeline' : 'Save and insert'}</Button>
        </> : <Button type="button" size="sm" disabled={recording.isStarting} onClick={() => {
          if (recording.isRecording) { recording.stopRecording(); if (playback.isScrolling) playback.toggleScrolling() }
          else { playback.resetScroll(); void recording.startRecording() }
        }}>{recording.isStarting ? 'Starting…' : recording.isRecording ? 'Stop recording' : 'Start recording'}</Button>}
      </footer>
    </div>
  </section>
}

function LiveCamera({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = ref.current
    if (!video) return
    video.srcObject = stream
    return () => { video.srcObject = null }
  }, [stream])
  return <video ref={ref} className="max-h-28 rounded-lg" aria-label="Camera preview" autoPlay muted playsInline />
}