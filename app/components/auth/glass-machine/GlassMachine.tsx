"use client"

import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import styles from '../AuthLanding.module.css'
import { createGlassRenderer } from './renderer'

export function GlassMachine() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !window.matchMedia || !window.WebGLRenderingContext ||
        !window.ResizeObserver || !window.IntersectionObserver) return

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let renderer: ReturnType<typeof createGlassRenderer> = null
    let visible = false
    let lost = false
    let time = 0
    let frame = 0
    let last = 0

    function tick(now: number) {
      if (!renderer) return
      if (!last) last = now
      const elapsed = now - last
      if (elapsed >= 32) {
        time += Math.min(elapsed, 80) / 1000
        last = now
        renderer.draw(time)
      }
      frame = requestAnimationFrame(tick)
    }

    const stop = () => {
      cancelAnimationFrame(frame)
      last = 0
    }
    const release = () => {
      stop()
      renderer?.dispose()
      renderer = null
      setReady(false)
    }
    const update = () => {
      stop()
      if (motion.matches || lost) return release()
      if (!visible || document.hidden) return
      renderer ??= createGlassRenderer(canvas)
      if (!renderer || !renderer.resize()) return release()
      renderer.draw(time)
      setReady(true)
      frame = requestAnimationFrame(tick)
    }
    const onLost = (event: Event) => {
      event.preventDefault()
      lost = true
      release()
    }
    const onRestored = () => {
      lost = false
      update()
    }
    const viewport = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      update()
    })
    const resize = new ResizeObserver(update)
    viewport.observe(canvas)
    resize.observe(canvas)
    canvas.addEventListener('webglcontextlost', onLost)
    canvas.addEventListener('webglcontextrestored', onRestored)
    motion.addEventListener('change', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      stop()
      viewport.disconnect()
      resize.disconnect()
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      motion.removeEventListener('change', update)
      document.removeEventListener('visibilitychange', update)
      renderer?.dispose()
    }
  }, [])

  return (
    <div className={styles.machine} aria-hidden="true">
      <canvas ref={canvasRef} className={ready ? 'visible' : 'invisible'} />
      {!ready && <Image src="/images/glass-machine.webp" alt="" fill unoptimized loading="eager" />}
    </div>
  )
}