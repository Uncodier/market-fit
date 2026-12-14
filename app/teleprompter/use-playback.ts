"use client"

import { useCallback, useLayoutEffect, useRef, useState } from "react"

const BASE_WPM = 150

// Round off floating-point noise before rounding a real partial second up.
const etaSeconds = (ms: number) => Math.ceil(Math.round(ms * 1000) / 1_000_000)

export function usePlayback(wordCount: number, speed: number, enabled = true) {
  const estimate = (wordCount / BASE_WPM) * 60_000 * (100 / speed)
  const duration = wordCount > 0 && speed > 0 && Number.isFinite(estimate) ? estimate : 0
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const [isScrolling, setScrolling] = useState(false)
  const [elapsedTime, setElapsed] = useState(0)
  const [totalSeconds, setTotal] = useState(etaSeconds(duration))
  const clock = useRef({ duration, remaining: duration, elapsed: 0, lastTick: null as number | null })
  const geometry = useRef({ range: -1, top: 0 })

  const publish = useCallback(() => {
    const { elapsed, remaining, lastTick } = clock.current
    const total = etaSeconds(elapsed + remaining)
    setElapsed(remaining ? Math.floor(elapsed / 1000) : total)
    setTotal(total)
    setScrolling(lastTick !== null)
  }, [])

  const advance = useCallback(() => {
    const c = clock.current
    if (c.lastTick === null) return
    const now = performance.now()
    const delta = Math.min(now - c.lastTick, c.remaining)
    c.elapsed += delta
    c.remaining -= delta
    c.lastTick = c.remaining > 0 ? now : null
  }, [])

  const project = useCallback(() => {
    const container = scrollContainerRef.current
    if (!container) return
    const { duration, remaining } = clock.current
    const range = Math.max(0, container.scrollHeight - container.clientHeight)
    container.scrollTop = duration ? range * (1 - remaining / duration) : 0
    // Read back the actual offset: browsers may round fractional CSS pixels.
    geometry.current = { range, top: container.scrollTop }
  }, [])

  const sync = useCallback(() => {
    advance()
    const container = scrollContainerRef.current
    if (container) {
      const range = Math.max(0, container.scrollHeight - container.clientHeight)
      const c = clock.current
      // A new range means reflow, not a seek: project the same fraction onto it.
      if (range > 0 && range === geometry.current.range && container.scrollTop !== geometry.current.top) {
        const unread = range - Math.max(0, Math.min(range, container.scrollTop))
        c.remaining = c.duration * unread / range
        if (!c.remaining) c.lastTick = null
      }
    }
    project()
    publish()
  }, [advance, project, publish])

  useLayoutEffect(() => {
    if (!enabled) {
      clock.current.lastTick = null
      geometry.current.range = -1
      return
    }
    advance() // Settle time at the old rate before repricing the unread fraction.
    const c = clock.current
    const container = scrollContainerRef.current
    const range = container ? container.scrollHeight - container.clientHeight : 0
    const unread = geometry.current.range < 0 && container && range > 0
      ? 1 - Math.max(0, Math.min(1, container.scrollTop / range))
      : c.duration ? c.remaining / c.duration : 1
    c.remaining = duration * unread
    c.duration = duration
    if (!duration || !scrollContainerRef.current) c.lastTick = null
    project()
    publish()
  }, [duration, enabled, advance, project, publish])

  useLayoutEffect(() => {
    const container = scrollContainerRef.current
    if (!enabled || !container) return
    const onScroll = () => {
      if (container.scrollTop !== geometry.current.top) sync()
    }
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null
    observer?.observe(container)
    // Content can rewrap while the viewport's own dimensions stay fixed.
    for (const child of Array.from(container.children)) observer?.observe(child)
    window.addEventListener("resize", sync)
    container.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      observer?.disconnect()
      window.removeEventListener("resize", sync)
      container.removeEventListener("scroll", onScroll)
    }
  }, [enabled, wordCount, sync])

  useLayoutEffect(() => {
    if (!enabled || !isScrolling) return
    let frame: number
    const tick = () => {
      sync()
      if (clock.current.lastTick !== null) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [enabled, isScrolling, sync])

  const resetScroll = useCallback(() => {
    const c = clock.current
    c.lastTick = null
    c.elapsed = 0
    c.remaining = c.duration
    if (enabled) project()
    else if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0
    publish()
  }, [enabled, project, publish])

  const startScrolling = useCallback(() => {
    const c = clock.current
    if (!enabled || c.lastTick !== null || !scrollContainerRef.current || !c.duration) return
    sync()
    if (!c.remaining) resetScroll()
    c.lastTick = performance.now()
    publish()
  }, [enabled, publish, resetScroll, sync])

  const pauseScrolling = useCallback(() => {
    if (clock.current.lastTick === null) return
    sync()
    clock.current.lastTick = null
    publish()
  }, [publish, sync])

  const toggleScrolling = useCallback(() => {
    if (clock.current.lastTick === null) startScrolling()
    else pauseScrolling()
  }, [startScrolling, pauseScrolling])

  return { scrollContainerRef, isScrolling, startScrolling, pauseScrolling, toggleScrolling, resetScroll, elapsedTime, totalSeconds }
}