import { useEffect, useRef, useState } from "react"
import { Button } from "@/app/components/ui/button"
import { Eye, X } from "@/app/components/ui/icons"

function constrain(x: number, y: number) {
  return {
    x: Math.max(0, Math.min(window.innerWidth - 192, x)),
    y: Math.max(0, Math.min(window.innerHeight - 144, y)),
  }
}

export function CameraPreview({ stream }: { stream: MediaStream }) {
  const [visible, setVisible] = useState(true)
  const [position, setPosition] = useState(() => constrain((window.innerWidth - 192) / 2, 64))
  const video = useRef<HTMLVideoElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const element = video.current
    if (!element) return
    element.srcObject = stream
    return () => { element.srcObject = null }
  }, [stream, visible])
  useEffect(() => {
    const resize = () => setPosition(previous => constrain(previous.x, previous.y))
    window.addEventListener("resize", resize)
    return () => window.removeEventListener("resize", resize)
  }, [])

  if (!visible) return (
    <Button variant="secondary" size="icon" aria-label="Show preview" title="Show preview" className="!absolute top-16 left-1/2 z-10 h-12 w-12 md:h-8 md:w-8 -translate-x-1/2 bg-black text-white ring-1 ring-white/25 hover:bg-black/90" onClick={() => setVisible(true)}>
      <Eye size={16} />
    </Button>
  )
  return (
    <div className="absolute z-10 overflow-hidden rounded-lg border bg-black text-white" style={{ left: position.x, top: position.y }}>
      <video ref={video} autoPlay playsInline muted className="h-36 w-48 -scale-x-100 object-cover"
        onClick={event => { void event.currentTarget.play().catch(() => {}) }} />
      <div className="absolute inset-x-0 top-0 cursor-grab touch-none select-none bg-black/60 px-2 py-1 text-xs"
        onPointerDown={event => {
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { x: event.clientX - position.x, y: event.clientY - position.y }
        }}
        onPointerMove={event => {
          if (drag.current) setPosition(constrain(event.clientX - drag.current.x, event.clientY - drag.current.y))
        }}
        onLostPointerCapture={() => { drag.current = null }}>
        REC · Drag to move
      </div>
      <Button variant="secondary" aria-label="Hide preview" title="Hide preview" size="icon" className="!absolute right-0 top-0 h-12 w-12 md:h-8 md:w-8 bg-black text-white ring-1 ring-inset ring-white/25 hover:bg-black/90" onClick={() => setVisible(false)}>
        <X size={16} />
      </Button>
    </div>
  )
}