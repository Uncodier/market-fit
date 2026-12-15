import { canvasPosterColors, type DemoCanvas } from './fixtures'

/** CSS artwork only: thumbnails and frames need no image host, iframe or signed media. */
export function CanvasPoster({ canvas }: { canvas: DemoCanvas }) {
  const [ink, accent, paper] = canvasPosterColors[canvas.palette % canvasPosterColors.length]
  return <div aria-hidden="true" className="relative isolate flex h-full min-h-14 w-full flex-col justify-between overflow-hidden p-[6%] text-left"
    style={{ backgroundColor: ink, color: paper }}>
    <div className="absolute -right-[8%] -top-1/3 -z-10 aspect-square w-[62%] border-[1em] opacity-90"
      style={{ borderColor: accent, borderRadius: canvas.palette % 2 ? '6%' : '50%', transform: 'rotate(25deg)' }} />
    <span className="truncate text-[0.6em] font-bold uppercase tracking-[0.18em]">{canvas.series}</span>
    <strong className="relative max-w-[76%] break-words text-balance text-lg font-semibold leading-none tracking-tight">{canvas.captions?.[0] ?? canvas.title}</strong>
    <span className="flex gap-1">{[0, 1, 2].map(i => <i key={i} className="h-1 w-5 rounded-full" style={{backgroundColor: paper, opacity: i === 0 ? 1 : 0.35}} />)}</span>
  </div>
}