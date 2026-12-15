import type { CanvasListItem } from '@/lib/canvas/contracts'
import { escapeText } from '@/lib/canvas/model-types'

export const canvasPosterColors = [
  ['#251c46', '#f6c76d', '#c093ff'], ['#02453d', '#ace8ad', '#fff3b0'],
  ['#8b2f28', '#ffbb93', '#fbddc7'], ['#173c56', '#9ddae3', '#e7e2b7'],
] as const

const workspaceNumbers: Record<string, string> = {
  'demo-saas-en-123': '01', 'demo-ecom-es-456': '02', 'demo-habituall': '03',
}

const titles: Record<string, readonly string[]> = {
  'demo-saas-en-123': ['Product launch film', 'Release notes carousel', 'Customer summit invitation', 'Winter keynote'],
  'demo-ecom-es-456': ['Spring lookbook', 'Studio collection reveal', 'Weekend editorial', 'Winter collection'],
  'demo-habituall': ['Open studio week', 'Member spotlight', 'Community breakfast', 'Winter workshops'],
}

export interface DemoCanvas extends CanvasListItem { palette: number; series: string; captions?: readonly string[] }

export function demoCanvases(siteId: string): DemoCanvas[] {
  const formats = [[1920, 1080, 12000], [1080, 1080, 8000], [1080, 1920, 15000], [1920, 1080, 6000]]
  const series = ['Motion studies', 'Studio journal', 'Field notes', 'From the archive']
  return (Object.hasOwn(titles, siteId) ? titles[siteId] : []).map((title, i) => ({
    id: `ca0000${workspaceNumbers[siteId]}-0000-4000-8000-00000000000${i + 1}`, title, width: formats[i][0], height: formats[i][1], duration_ms: formats[i][2],
    head_version: [4, 2, 3, 1][i], updated_at: `2026-05-${18 - i}T12:00:00Z`,
    archived_at: i === 3 ? '2026-05-15T12:00:00Z' : null, palette: i, series: series[i],
  }))
}

/** Real editable layers; earlier revisions show the composition before its final layout. */
export function sampleCanvasHtml(canvas: DemoCanvas, version: number) {
  const w = canvas.width!, h = canvas.height!, d = canvas.duration_ms!, round = Math.round
  const [ink, accent, paper] = canvasPosterColors[canvas.palette]
  const offset = canvas.head_version - version, motif = round(w * .62)
  const x = round(w * .46), radius = canvas.palette % 2 ? '6%' : '50%'
  const bounds = (x: number, y: number, width: number, height: number) =>
    `--x:${round(x)}px;--y:${round(y)}px;--w:${round(width)}px;--h:${round(height)}px`
  const keys = JSON.stringify([{ t: 0, x, rotate: 25 }, { t: d - 1, x: x - round(w * .14), rotate: 85, ease: 'ease-in-out' }])
  const progress = [0, 1, 2].map(i => `  <div class="cv-layer cv-box" data-layer-id="mark-${i + 1}" data-name="Progress mark ${i + 1}" style="${bounds(w * (.06 + .065 * i), h * .92, w * .05, h * .01)};background:${paper};border-radius:8px;--opacity:${i ? .35 : 1}"></div>`)
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeText(canvas.title)}</title></head><body>
<main class="cv-stage" data-cv-runtime="1" data-width="${w}" data-height="${h}" data-duration-ms="${d}" data-fps="30">
  <div class="cv-layer cv-box" data-layer-id="backdrop" data-name="Background" style="${bounds(0, 0, w, h)};background:${ink}"></div>
  <div class="cv-layer cv-box" data-layer-id="motif" data-name="Accent motif" data-keys='${keys}' style="${bounds(x, -h / 3, motif, motif)};--rotate:25deg;border-style:solid;border-color:${accent};border-width:${round(w * .045)}px;border-radius:${radius}"></div>
  <p class="cv-layer cv-text" data-layer-id="series" data-name="Series" style="${bounds(w * .06, h * .06, w * .85, h * .1)};color:${paper};font-size:${round(w * .024)}px;letter-spacing:3px;font-weight:700">${escapeText(canvas.series.toUpperCase())}</p>
  <h1 class="cv-layer cv-text" data-layer-id="headline" data-name="Headline" style="${bounds(w * .06, h * (.41 + offset * .03), w * .76, h * .4)};color:${paper};font-size:${round(w * .066)}px;font-weight:600;line-height:1">${escapeText(canvas.title)}</h1>
${progress.join('\n')}
</main></body></html>`
}