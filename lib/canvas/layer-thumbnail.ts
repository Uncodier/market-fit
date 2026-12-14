import type { CanvasDocument, CanvasLayer } from './model-types'
import { projectLayerThumbnail } from './projection'
import { filmstripCamera, type FilmstripSample } from './filmstrip'

/** One scriptless frame per clip, not a browsing context or player per sample. */
export function canvasLayerThumbnail(doc: CanvasDocument, layer: CanvasLayer, samples: readonly FilmstripSample[], viewport: { width: number; height: number }) {
  if (!samples.length) return null
  const projected = projectLayerThumbnail(doc,layer)
  if (!projected) return null
  const camera = filmstripCamera(samples)
  const px = (value: number) => `${Number(value.toFixed(5))}px`
  const {w,h} = camera
  const scale = viewport.width && viewport.height
    ? Math.min(viewport.width/(w*samples.length),viewport.height/h)
    : `min(tan(atan2(100vw,${px(w*samples.length)})),tan(atan2(100vh,${px(h)})))`
  const cells = samples.map(({time,pose})=>`<div class="cv-thumb-tile" data-time-ms="${time}"><div class="cv-thumb-view"><div class="cv-thumb-pose" style="left:${px(pose.x-camera.x)};top:${px(pose.y-camera.y)};width:${px(pose.w)};height:${px(pose.h)};opacity:${pose.opacity};transform:rotate(${pose.rotate%360}deg) scale(${pose.scale})">${projected.html}</div></div></div>`).join('')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<style>
*{box-sizing:border-box}html,body{height:100%;margin:0;overflow:hidden}body{background:#8b929d;color:#181818;font:16px system-ui,sans-serif}
#cv-stage{display:grid;height:100%;grid-template-columns:repeat(${samples.length},minmax(0,1fr))}
.cv-thumb-tile{position:relative;overflow:hidden}
.cv-thumb-tile+.cv-thumb-tile::after{content:'';position:absolute;inset:0 auto 0 0;border-left:1px solid #20232b66}
.cv-thumb-view{position:absolute;left:50%;top:50%;width:${px(w)};height:${px(h)};transform:translate(-50%,-50%) scale(${scale})}
.cv-thumb-pose{position:absolute}[data-cv-l]{width:100%;height:100%;margin:0}[data-cv-l] svg,svg[data-cv-l]{max-width:100%;max-height:100%}
${projected.css}</style></head><body><div id="cv-stage">${cells}</div></body></html>`
}