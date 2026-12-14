import { createCanvasStarter, editCanvasLayer, insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { createHash } from 'node:crypto'
import { site, uuid } from './fixture'

export const hash = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex')
function asset(n: number, ext: string, mime: string) {
  const id = uuid(n), digest = hash(`fixture object ${n}`), bytes = Buffer.byteLength(`fixture object ${n}`)
  return { id, digest, bytes, ext, mime, key:`${site}/${id}/${digest}.${ext}`, object:uuid(n + 100), generation:`g-${n}` }
}
export const assets = {
  font: asset(801,'woff2','font/woff2'), svg: asset(802,'svg','image/svg+xml'),
  video: asset(803,'mp4','video/mp4'), audio: asset(804,'wav','audio/wav'),
  file: asset(805,'pdf','application/pdf'), decoy: asset(806,'mp4','video/mp4'),
}
export type SourceAsset = typeof assets.font
export const inert = `<!-- café 🪷 <video data-asset-id="${assets.decoy.id}"></video> -->\r\n` +
  `<script>const hint = 'data-asset-id="${assets.decoy.id}"';</script><style>.caption::before { content: 'data-font-asset-id'; }</style>`
export const custom = `<section title='data-asset-id="${assets.decoy.id}"'><b>A &amp; B</b><br><svg viewBox="0 0 10 10"><circle r="3"/></svg></section>`
export const clip = `<div class="cv-layer cv-video" data-layer-id="talk" data-in="1000" data-out="4000" data-media-offset-ms="300"><video data-asset-id="${assets.video.id}"></video></div>`
export const stage = (inner: string) => `<main class="cv-stage" data-cv-runtime="1" data-width="320" data-height="180" data-duration-ms="5000">${inner}</main>`

export function editorScene() {
  const starter = createCanvasStarter({ title:'Opening 🎬', width:320, height:180 }).replace('</head>',inert+'</head>')
  let html = editCanvasLayer(parseCanvasDocument(starter),'headline', { fontAssetId:assets.font.id, x:18, inMs:100, outMs:4500 })
  for (const kind of ['svg','audio','file'] as const) {
    html = insertCanvasLayer(parseCanvasDocument(html), {kind, id:kind, assetId:assets[kind].id, inMs:200})
  }
  html = insertCanvasLayer(parseCanvasDocument(html), {kind:'html',id:'card',html:custom, x:36, inMs:500})
  return html.replace('</main>', clip+'</main>')
}

// Independent expectations; do not use derived rows as the pin/job oracle.
export const sceneBindings = [
  {id:assets.font.id,kind:'font',layer:'headline',a:100,b:4500,o:0},
  {id:assets.svg.id,kind:'svg',layer:'svg',a:200,b:5000,o:0},
  {id:assets.audio.id,kind:'audio',layer:'audio',a:200,b:5000,o:0},
  {id:assets.file.id,kind:'file',layer:'file',a:200,b:5000,o:0},
  {id:assets.video.id,kind:'video',layer:'talk',a:1000,b:4000,o:300},
]
