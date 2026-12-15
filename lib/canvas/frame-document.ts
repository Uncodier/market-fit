import { frameRuntimeV1 } from './frame-script'
import { projection } from './projection'
import { sampleCanvasLayer } from './runtime'
import type { CanvasDocument } from './model-types'

export type FrameMode = 'design' | 'preview'
export type FrameNestedSelection = { layer: number; element: number }
export function createFrameIdentity() {
  const token = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), n => n.toString(16).padStart(2,'0')).join('')
  return { nonce:token(),session:token() }
}
export function createFrameDocument(doc: CanvasDocument, mode: FrameMode, { nonce, session }: ReturnType<typeof createFrameIdentity>, playbackShortcut = false) {
  if (![nonce,session].every(s => /^[a-f0-9]{48}$/.test(s)) || !['design','preview'].includes(mode)) throw new Error('Invalid frame identity.')
  const { html,css } = projection(doc,mode === 'design')
  const policy = `default-src 'none'; script-src 'nonce-${nonce}'; script-src-attr 'none'; style-src 'unsafe-inline'; img-src blob:; media-src blob:; font-src blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'; manifest-src 'none'`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><style>
html,body{margin:0;width:100%;height:100%;overflow:hidden}#cv-stage{position:absolute;left:50%;top:50%;overflow:hidden;isolation:isolate;width:${doc.width}px;height:${doc.height}px;background:white;transform-origin:center;color:#181818;font:16px system-ui,sans-serif}
*{box-sizing:border-box}[data-cv-l]{position:absolute;top:0;left:0;margin:0;display:none;transform-origin:center}[data-cv-media]{display:block}[data-cv-font]::after{content:'Font unavailable';font:12px system-ui,sans-serif;color:#555;background:#eee}
#cv-stage [data-cv-fallback]:not([hidden]){display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:4px;overflow:hidden;background:#e7e7ea;color:#41414c;font:16px/1.2 system-ui,sans-serif;text-align:center}
#cv-stage [data-cv-l]>[data-cv-fallback]:not([hidden]){position:absolute;inset:0;z-index:1;container-type:size}
#cv-stage [data-cv-l]>[data-cv-fallback]>svg{width:clamp(24px,24cqmin,144px);height:auto;max-height:58%;flex:none}
#cv-stage [data-cv-l]>[data-cv-fallback]>[data-cv-status]{font-size:clamp(12px,7cqmin,56px)}
#cv-stage [data-cv-fallback][hidden]{display:none}
#cv-nested-selection{position:absolute;z-index:1;pointer-events:none;box-shadow:inset 0 0 0 2px #38bdf8}
${css}</style></head><body><div id="cv-stage">${html}</div>${mode==='design'?'<div id="cv-nested-selection" hidden aria-hidden="true"></div>':''}<script nonce="${nonce}" data-session="${session}" data-mode="${mode}" data-width="${doc.width}" data-height="${doc.height}" data-layers="${doc.layers.length}"${playbackShortcut?' data-playback-shortcut':''}>${frameRuntimeV1}</script></body></html>`
}

export type FrameGesture = { layerId: string; x: number; y: number; w: number; h: number }
export function frameAudioGain(doc: CanvasDocument, timeMs: number) {
  const time = Number.isFinite(timeMs) ? Math.max(0, Math.min(timeMs, doc.durationMs)) : 0
  return doc.masterVolume / 100 * Math.min(1,
    doc.audioFadeInMs ? time / doc.audioFadeInMs : 1,
    doc.audioFadeOutMs ? (doc.durationMs - time) / doc.audioFadeOutMs : 1)
}
export function frameSample(doc: CanvasDocument, timeMs: number, gesture?: FrameGesture | null) {
  const packet = new Float64Array(doc.layers.length*9)
  doc.layers.forEach((layer,i) => {
    const p = sampleCanvasLayer(layer,timeMs)
    if (gesture?.layerId === layer.id && [gesture.x,gesture.y,gesture.w,gesture.h].every(Number.isFinite) && gesture.w > 0 && gesture.h > 0) {
      p.x = gesture.x; p.y = gesture.y; p.w = gesture.w; p.h = gesture.h
    }
    packet.set([p.x,p.y,p.w,p.h,p.rotate,p.opacity,p.scale,p.visible ? 1 : 0,p.mediaSeconds],i*9)
  })
  return packet
}

export function frameSelection(doc: CanvasDocument, mode: FrameMode, token: string, data: unknown) {
  if (mode !== 'design' || !Array.isArray(data) || data.length !== 4 || data[0] !== token || !['select','text'].includes(data[1]) ||
    !Number.isInteger(data[2]) || data[2] < 0 || data[2] >= doc.layers.length || !Number.isInteger(data[3]) || data[3] < -1) return null
  const layer = doc.layers[data[2]]
  if (!layer.id || doc.layers.some(l => l !== layer && l.id === layer.id) || data[3] >= layer.elements.length ||
    data[1] === 'text' && (!layer.editable || layer.locked || layer.text === null)) return null
  return { kind:data[1] as 'select'|'text',id:layer.id,element:layer.elements[data[3]] }
}