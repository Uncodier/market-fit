import { useSyncExternalStore } from 'react'
import { Play, Pause, ChevronLeft, ChevronRight } from '@/app/components/ui/icons'
import { stepCanvasFrame } from '@/lib/canvas/runtime'
import type { CanvasDocument } from '@/lib/canvas/model-types'
import { CanvasClock, formatTime } from './clock'
import { Action } from './controls'
import styles from './editor-layout.module.css'

export function ViewerTransport({clock,doc,spaceShortcut}:{clock:CanvasClock;doc:CanvasDocument;spaceShortcut:boolean}) {
  const s=useSyncExternalStore(clock.subscribe,clock.get,clock.get)
  const action=s.playing?'Pause':'Play'
  return <div className={styles.transport} role="group" aria-label="Playback controls">
    <output>{formatTime(s.time)} <span>/ {formatTime(doc.durationMs)}</span></output>
    <div>
      <Action variant="ghost" aria-label="Step back one frame" title="Previous frame" onClick={()=>clock.seek(stepCanvasFrame(s.time,-1,doc.fps,doc.durationMs))}><ChevronLeft size={16}/></Action>
      <Action variant="ghost" aria-label={action} title={spaceShortcut?`${action} (Space)`:action} aria-keyshortcuts={spaceShortcut?'Space':undefined} onClick={clock.togglePlayback}>{s.playing?<Pause size={19}/>:<Play size={19}/>}</Action>
      <Action variant="ghost" aria-label="Step forward one frame" title="Next frame" onClick={()=>clock.seek(stepCanvasFrame(s.time,1,doc.fps,doc.durationMs))}><ChevronRight size={16}/></Action>
    </div>
    <label><input type="checkbox" checked={s.loop} onChange={e=>clock.setLoop(e.target.checked)}/> Loop</label>
  </div>
}
