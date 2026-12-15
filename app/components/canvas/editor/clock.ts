export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
export function formatTime(ms: number) {
  return `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(Math.floor(ms) % 1000).padStart(3, '0')}`
}

/** Time is local to the editor. Subscribers can display a pose without touching the draft. */
export class CanvasClock {
  private listeners = new Set<() => void>()
  private frame = 0
  private start = 0
  private duration = 5000
  private state = { time: 0, playing: false, loop: false }
  get = () => this.state
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  private update(value: Partial<typeof this.state>) { this.state = { ...this.state, ...value }; this.listeners.forEach(fn => fn()) }
  setDuration(n: number) { this.duration = Math.max(1, n); if (this.state.time > this.duration) this.seek(this.duration) }
  seek(t: number) { this.pause(); this.update({ time: clamp(Math.round(t), 0, this.duration) }) }
  pause() { cancelAnimationFrame(this.frame); if (this.state.playing) this.update({ playing: false }) }
  togglePlayback = () => { if (this.state.playing) this.pause(); else this.play() }
  setLoop(loop: boolean) { this.update({ loop }) }
  play() {
    if (this.state.playing) return
    const t = this.state.time >= this.duration ? 0 : this.state.time
    this.start = performance.now() - t; this.update({ time: t, playing: true })
    const tick = (now: number) => {
      if (!this.state.playing) return
      let time = Math.max(0, Math.round(now - this.start))
      if (time >= this.duration) {
        if (!this.state.loop) { this.update({ time: this.duration, playing: false }); return }
        time %= this.duration; this.start = now - time
      }
      this.update({ time }); this.frame = requestAnimationFrame(tick)
    }
    this.frame = requestAnimationFrame(tick)
  }
}