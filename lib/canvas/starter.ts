import { escapeText } from './model-types'

/** Mirrors canvas_private.starter; browser creates send the template ID, not a client expansion. */
export function createCanvasStarter(input: { title: string; width?: number; height?: number; fps?: number; duration_ms?: number }) {
  const { width: w = 1920, height: h = 1080, duration_ms: d = 5000, fps = 30 } = input
  if (![w, h, d].every(n => Number.isSafeInteger(n) && n >= 1) || Math.max(w, h) > 16384 || d > 7200000 || ![24, 25, 30, 60].includes(fps)) {
    throw new Error('Unsupported Canvas dimensions or timing.')
  }
  const name = input.title.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '')
  if (!name || [...name].length > 200) throw new Error('Use a title between 1 and 200 characters.')
  const title = escapeText(name)
  const px = (n: number) => Math.max(1, Math.floor(n))
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>
<body><main class="cv-stage" data-cv-runtime="1" data-width="${w}" data-height="${h}" data-duration-ms="${d}" data-fps="${fps}">
  <div class="cv-layer cv-box" data-layer-id="backdrop" data-name="Background" style="--x:0px;--y:0px;--w:${w}px;--h:${h}px;background:#18302c"></div>
  <h1 class="cv-layer cv-text" data-layer-id="headline" data-name="Headline" data-in="0" data-out="${d}" style="--x:${Math.floor(w/16)}px;--y:${Math.floor(h/3)}px;--w:${px(w*7/8)}px;--h:${px(h/4)}px;color:white;font-size:${px(h/12)}px">${title}</h1>
</main></body></html>`
}