import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Textarea } from '@/app/components/ui/textarea'
import { wrapCanvasSelection, type CanvasDocument, type CanvasRange } from '@/lib/canvas/document'
import { Action } from './controls'
import type { CanvasDraftSession, FieldBuffer } from './draft-session'
import { editSource, rawRange, textareaText, type BeforeEdit } from './source-text'

type Selection = { raw: string; range: CanvasRange }
type Props = { doc: CanvasDocument; session: CanvasDraftSession; propose: (source: string, id: string) => void; report: (s: string) => void }

export function SourcePanel({doc, session, propose, report}: Props) {
  const area = useRef<HTMLTextAreaElement>(null)
  const buffer = useRef<(FieldBuffer & { raw: string }) | null>(null)
  const before = useRef<(BeforeEdit & { view: string }) | null>(null)
  const composing = useRef(false), blurred = useRef(false)
  const [draft, setDraft] = useState<string | null>(null), [error, setError] = useState('')
  const [selection, select] = useState<Selection | null>(null)
  const pending = useRef<Selection | null>(null)
  const raw = draft ?? doc.source

  // React's synthetic beforeInput doesn't expose every native edit (notably
  // deletions). Read the actual pre-mutation selection, not yesterday's select.
  useEffect(() => {
    const el = area.current!
    const capture = (e: InputEvent) => { before.current = { view: el.value, start: el.selectionStart, end: el.selectionEnd, inputType: e.inputType } }
    el.addEventListener('beforeinput', capture)
    return () => {
      el.removeEventListener('beforeinput', capture)
      if (buffer.current) session.clearBuffer(buffer.current)
      buffer.current = null; before.current = null
    }
  }, [session])

  function begin() {
    if (buffer.current) return buffer.current
    const from = doc.source
    function reset() { buffer.current = null; before.current = null; setDraft(null); setError('') }
    const b = { raw: from, apply() {
      if (composing.current) throw new Error('Finish composing before applying the source edit.')
      try { session.edit(b.raw, from); reset() }
      catch (e) { setError(e instanceof Error ? e.message : 'Could not apply this field.'); throw e }
    }, cancel() { reset(); select(null); pending.current = null } }
    session.setBuffer(b); buffer.current = b
    return b
  }
  function selected(el: HTMLTextAreaElement, source: string) {
    return el.selectionStart === el.selectionEnd || textareaText(source) !== el.value ? null : {
      raw: source, range: rawRange(source, { start: el.selectionStart, end: el.selectionEnd }),
    }
  }
  // A textarea's own select event also covers setSelectionRange and other
  // non-keyboard selections that React's document-level onSelect may miss.
  useLayoutEffect(() => {
    const el = area.current!
    const update = () => select(selected(el, buffer.current?.raw ?? doc.source))
    el.addEventListener('select', update)
    el.addEventListener('selectionchange', update) // including a collapsed caret
    return () => { el.removeEventListener('select', update); el.removeEventListener('selectionchange', update) }
  }, [doc.source])
  function input(el: HTMLTextAreaElement) {
    if (!session.editable) return
    const b = begin(), hint = before.current
    b.raw = editSource(b.raw, el.value, hint?.view === textareaText(b.raw) ? hint : null, el.selectionEnd)
    before.current = null
    setDraft(b.raw); setError(''); select(selected(el, b.raw))
  }
  function finish(cancel = false) {
    if (!buffer.current) return
    try { if (cancel) session.discardBuffer(); else session.commitBuffer() }
    catch { /* apply keeps the rejected draft and displays the error. */ }
  }
  function wrap(s: Selection) {
    try {
      if (!session.editable || session.getState().source !== s.raw || doc.source !== s.raw || buffer.current)
        throw new Error('Source changed. Select the element again before wrapping.')
      const id = crypto.randomUUID()
      propose(wrapCanvasSelection(doc, s.range, id), id)
    } catch (e) { report(e instanceof Error ? e.message : 'Cannot wrap this selection.') }
  }
  // A click need not blur the textarea. If it commits a draft, wait for the
  // parent's matching doc AND proposal callback (its review uses doc.source).
  useLayoutEffect(() => {
    const s = pending.current
    if (!s) return
    pending.current = null
    wrap(s)
  })
  function requestWrap() {
    const s = area.current && selected(area.current, raw)
    if (!s || composing.current) return
    // Arm the one-shot before committing: the external store can synchronously
    // render the parent with the new document. Never wrap with the old parser.
    if (s.raw !== doc.source) pending.current = s
    try { session.commitBuffer() }
    catch (e) { pending.current = null; report(e instanceof Error ? e.message : 'Cannot apply the source edit.'); return }
    if (s.raw === doc.source) wrap(s)
  }
  return <section className="min-w-0 space-y-2">
    <label className="block min-w-0 text-xs text-muted-foreground">HTML source
      <Textarea ref={area} aria-label="HTML source" spellCheck={false} className="min-h-72 font-mono text-xs text-foreground"
        readOnly={!session.editable} value={textareaText(raw)} onChange={e => input(e.currentTarget)}
        onCompositionStart={() => { if (session.editable) { composing.current = true; blurred.current = false; begin() } }}
        onCompositionEnd={e => {
          if (!composing.current) return
          input(e.currentTarget); composing.current = false
          if (blurred.current) finish()
        }}
        onFocus={() => { blurred.current = false }}
        onBlur={() => { if (composing.current) blurred.current = true; else finish() }}
        onKeyDown={e => {
          if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'Escape' || e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault(); e.stopPropagation(); finish(e.key === 'Escape')
          }
        }} />
      {error && <span role="alert" className="text-destructive">{error}</span>}
    </label>
    <p className="text-xs text-muted-foreground">Source is preserved exactly. Leave the field or press Ctrl/⌘ + Enter to apply your edit.</p>
    {session.editable && <Action disabled={selection?.raw !== raw} onClick={requestWrap}>Wrap selected element…</Action>}
  </section>
}