import { CanvasApiError, CanvasUnknownOutcomeError, type CanvasTransport } from '@/lib/canvas/transport'
import { matchesCommand, type CanvasCommand, type CanvasReceipt, type CanvasSnapshot } from '@/lib/canvas/contracts'
import { confirmedRejection, type CanvasOperationSlot } from './operation-slot'

type Status = 'saved' | 'unsaved' | 'saving' | 'conflict' | 'failed' | 'unknown' | 'denied'
export interface FieldBuffer { apply(): void; cancel(): void }
interface DraftState { source: string; version: number; status: Status; error: string; buffered: boolean; generation: number }
export const accessLost = (e: unknown) => e instanceof CanvasApiError && [401, 403, 404].includes(e.status)
const fail = (message: string): never => { throw new Error(message) }

/** One mounted document owns one save queue, independent of compact/full presentation. */
export class CanvasDraftSession {
  private listeners = new Set<() => void>()
  private before: string[] = []
  private after: string[] = []
  private base: string
  private state: DraftState
  private timer?: ReturnType<typeof setTimeout>
  private saving?: Promise<CanvasReceipt>
  private uncertain?: { key: string; command: Extract<CanvasCommand, { action: 'replace' }> }
  private buffer?: FieldBuffer
  private active = true
  private busy = false
  private externalVersion = 0

  constructor(readonly api: CanvasTransport, readonly snapshot: CanvasSnapshot, readonly pinned: boolean,
    private onSaved: (r: CanvasReceipt) => void, readonly operations?: CanvasOperationSlot) {
    this.base = snapshot.html
    this.state = { source: this.base, version: snapshot.version, status: 'saved', error: '', buffered: false, generation: 0 }
  }
  get editable() { return this.active && !this.busy && !this.pinned && this.snapshot.permissions.edit && !this.snapshot.archived_at && this.state.status !== 'denied' }
  get live() { return this.active && this.state.status !== 'denied' }
  get reserved() { return this.busy }
  get hasSourceEdits() { return this.state.source !== this.base || !!this.buffer }
  get isDirty() { return this.state.source !== this.base || !!this.buffer || !!this.saving || !!this.uncertain || this.busy }
  get canUndo() { return this.editable && this.before.length > 0 }
  get canRedo() { return this.editable && this.after.length > 0 }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getState = () => this.state
  private publish(p: Partial<DraftState>) {
    this.state = { ...this.state, ...p }; this.listeners.forEach(fn => fn())
  }
  activate() { this.active = true }
  dispose() { this.active = false; clearTimeout(this.timer); this.buffer = undefined }
  deny() {
    clearTimeout(this.timer); this.before = []; this.after = []; this.base = ''; this.uncertain = undefined; this.buffer = undefined
    this.publish({ source: '', status: 'denied', error: 'Canvas unavailable.', buffered: false })
  }
  markConflict(version: number) {
    if (!this.live || this.pinned || version <= this.state.version) return
    this.externalVersion = Math.max(version, this.externalVersion); clearTimeout(this.timer)
    this.publish({ status: 'conflict', error: `A newer revision is available (v${version}). Compare before continuing.` })
  }
  setBuffer(next?: FieldBuffer) {
    if (this.buffer === next) return
    if (next && this.buffer) this.commitBuffer()
    this.buffer = next; this.publish({ buffered: !!next })
  }
  clearBuffer(buffer: FieldBuffer) { if (this.buffer === buffer) this.setBuffer() }
  discardBuffer() { this.buffer?.cancel(); this.setBuffer(); this.schedule() }
  commitBuffer() {
    const buffer = this.buffer
    if (!buffer) return
    buffer.apply(); this.clearBuffer(buffer)
  }
  private schedule() {
    clearTimeout(this.timer)
    if (this.state.status === 'unsaved' && this.editable) this.timer = setTimeout(() => {
      if (!this.buffer) void this.flush().catch(() => {})
    }, 1000)
  }
  private changed(source: string) {
    const sticky = ['saving', 'unknown', 'conflict', 'failed'].includes(this.state.status)
    this.publish({ source, status: sticky ? this.state.status : source === this.base ? 'saved' : 'unsaved', generation: this.state.generation + 1 })
    this.schedule()
  }
  edit(source: string, from: string) {
    if (!this.editable || from !== this.state.source) fail('Source changed. Select the object again before editing.')
    if (from === source) return
    if (new TextEncoder().encode(source).length > 256 * 1024) fail('Canvas source exceeds 256 KiB.')
    this.before = [...this.before.slice(-39), from]; this.after = []; this.changed(source)
  }
  undo() { this.commitBuffer(); if (this.canUndo) { this.after.push(this.state.source); this.changed(this.before.pop()!) } }
  redo() { this.commitBuffer(); if (this.canRedo) { this.before.push(this.state.source); this.changed(this.after.pop()!) } }
  discard() {
    if (!this.live || this.saving || this.uncertain || this.busy) return false
    clearTimeout(this.timer); this.buffer?.cancel(); this.setBuffer(); this.before = []; this.after = []
    this.publish({ source: this.base, status: this.externalVersion ? 'conflict' : 'saved', generation: this.state.generation + 1 }); return true
  }
  /** History commands temporarily exclude edits/saves; they may not displace an unknown write. */
  reserve() {
    if (!this.live || this.saving || this.uncertain || this.busy) fail('Finish the current operation first.')
    this.commitBuffer(); clearTimeout(this.timer); this.busy = true; this.publish({})
  }
  release() { this.busy = false; this.publish({}); this.schedule() }
  async flush(verifyHead = false): Promise<CanvasReceipt> {
    if (!this.live || this.busy) fail('Canvas unavailable or another operation is pending.')
    this.commitBuffer(); clearTimeout(this.timer)
    if (this.state.status === 'conflict' && !this.uncertain) fail(this.state.error)
    if (!this.saving) this.saving = this.drain().finally(() => { this.saving = undefined; if(this.live)this.publish({}) })
    const result = await this.saving
    if (verifyHead && this.live) {
      try {
        const latest = await this.api.getCanvas(this.snapshot.id, this.pinned ? this.snapshot.version : undefined)
        if (!this.live) fail('Editor closed.')
        if ((this.snapshot.permissions.edit&&!latest.permissions.edit) || (!this.snapshot.archived_at&&latest.archived_at)) {
          this.deny();fail('Canvas is no longer an editable target. Reopen before continuing.')
        }
        if (latest.version !== result.version || !!latest.archived_at !== !!this.snapshot.archived_at || latest.permissions.edit !== this.snapshot.permissions.edit) {
          this.markConflict(latest.version); fail('Canvas access or revision changed. Reopen before continuing.')
        }
      } catch (e) { if (this.live && accessLost(e)) this.deny(); throw e }
    }
    if (!this.live || this.isDirty || this.state.status === 'conflict') fail('The draft changed. Try again.')
    return result
  }
  private async drain(): Promise<CanvasReceipt> {
    let receipt: CanvasReceipt = { saved: true, changed: false, canvas_id: this.snapshot.id, version: this.state.version,
      editor_path: `/canvas/${this.snapshot.id}?version=${this.state.version}` }
    while (this.uncertain || this.state.source !== this.base) {
      if (!this.editable || this.externalVersion && !this.uncertain) fail('Cannot save to this revision.')
      const command = this.uncertain?.command ?? { action: 'replace' as const, expected_version: this.state.version, html: this.state.source }
      const key = this.uncertain?.key ?? this.api.newCanvasOperationId()
      this.publish({ status: 'saving', error: '' })
      try {
        if(!this.uncertain)this.operations?.begin(key)
        const r = this.uncertain ? await this.api.getCanvasOperation(key) : await this.api.commandCanvas(this.snapshot.id, command, key)
        if (!this.live) fail('Editor closed.')
        if (!r || !matchesCommand(r, command, this.snapshot.id)) throw new CanvasUnknownOutcomeError(key)
        this.operations?.clear(key); this.uncertain = undefined; this.base = command.html; receipt = r
        this.publish({ version: r.version }); this.onSaved(r)
        if (this.externalVersion > r.version) { this.markConflict(this.externalVersion); fail(this.state.error) }
        this.externalVersion = 0
      } catch (e) {
        if(this.uncertain&&confirmedRejection(e))this.uncertain=undefined
        if(e instanceof CanvasApiError && !(e instanceof CanvasUnknownOutcomeError) && !this.uncertain)this.operations?.clear(key)
        if (!this.live) throw e
        if (accessLost(e)) this.deny()
        else if (e instanceof CanvasUnknownOutcomeError || this.uncertain) {
          this.uncertain = { key, command }; this.publish({ status: 'unknown', error: 'The save outcome is unknown. Check its status before continuing.' })
        } else if (e instanceof CanvasApiError && e.code === 'version_conflict' || this.externalVersion) {
          this.externalVersion ||= e instanceof CanvasApiError && e.current_version || this.state.version + 1
          this.publish({ status: 'conflict', error: 'The Canvas has changed. Your draft is still here.' })
        } else this.publish({ status: 'failed', error: e instanceof CanvasApiError ? e.message : 'Could not save this draft.' })
        throw e
      }
    }
    if (this.state.status!=='saved'||this.state.error)this.publish({ status: 'saved', error: '' })
    return receipt
  }
}