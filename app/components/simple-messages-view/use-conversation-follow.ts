import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

const SCROLL_BOTTOM_THRESHOLD_PX = 80
export const SCROLL_POSITION_EPSILON_PX = 1

export function scrollPosition(container: HTMLDivElement) {
  const maxTop = Math.max(0, container.scrollHeight - container.clientHeight)
  // Safari can report positions outside the scroll range during rubber-banding.
  const top = Math.max(0, Math.min(container.scrollTop, maxTop))
  return { top, maxTop, distance: maxTop - top }
}

/** Follow the current thread until the reader scrolls up. No instance, log
 * subscriptions, pagination, or persistence are needed for a scoped pane. */
export function useConversationFollow(key?: string) {
  const messagesContainerRef = useRef<HTMLDivElement>(null)
  /** Follow new logs until the user scrolls up; Latest visibility is measured separately. */
  const stickToBottomRef = useRef(true)
  const [showJumpToLatest, setShowJumpToLatest] = useState(false)
  const lastScrollTopRef = useRef(0)

  const updateStickToBottomFromScroll = useCallback((allowResume = false) => {
    const container = messagesContainerRef.current
    if (!container) return
    const { top, distance } = scrollPosition(container)
    const nearBottom = distance <= SCROLL_BOTTOM_THRESHOLD_PX
    const scrollingUp = top < lastScrollTopRef.current && distance > SCROLL_POSITION_EPSILON_PX
    if (scrollingUp) stickToBottomRef.current = false
    else if (allowResume && top > lastScrollTopRef.current && nearBottom) stickToBottomRef.current = true
    // Visibility describes the viewport, not whether automatic following is enabled.
    // A small upward gesture must suspend following without flashing Latest.
    setShowJumpToLatest(!nearBottom)
  }, [])

  // Reset follow mode when switching instances (user expects to land on the latest for the new instance)
  useLayoutEffect(() => {
    stickToBottomRef.current = true
    lastScrollTopRef.current = 0
  }, [key])

  const scrollContainerToBottomImmediate = useCallback(() => {
    const container = messagesContainerRef.current
    if (container) {
      const { maxTop, distance } = scrollPosition(container)
      // Even a no-op assignment can interrupt native momentum scrolling in Safari.
      if (distance > SCROLL_POSITION_EPSILON_PX) container.scrollTop = maxTop
      lastScrollTopRef.current = scrollPosition(container).top
      setShowJumpToLatest(false)
    }
  }, [])

  /** Used after fetching logs: only snap down if the user was already following the tail. */
  const scrollToBottomImmediateIfStuck = useCallback(() => {
    // Layout/resize/fetch callbacks can run before the queued native scroll event.
    // Check the live position before a write erases the user's first upward move.
    updateStickToBottomFromScroll()
    if (stickToBottomRef.current) {
      scrollContainerToBottomImmediate()
    }
  }, [scrollContainerToBottomImmediate, updateStickToBottomFromScroll])
  const recordScroll = useCallback(() => {
    const container = messagesContainerRef.current
    if (!container) return
    updateStickToBottomFromScroll(true)
    lastScrollTopRef.current = scrollPosition(container).top
  }, [updateStickToBottomFromScroll])
  const resumeFollowing = useCallback(() => {
    stickToBottomRef.current = true
    setShowJumpToLatest(false)
    scrollContainerToBottomImmediate()
  }, [scrollContainerToBottomImmediate])

  return { resumeFollowing, messagesContainerRef, stickToBottomRef, showJumpToLatest, setShowJumpToLatest, lastScrollTopRef,
    recordScroll, scrollContainerToBottomImmediate, scrollToBottomImmediateIfStuck }
}

type Follow = ReturnType<typeof useConversationFollow>
export function useFollowObservers({ messagesContainerRef, stickToBottomRef, scrollToBottomImmediateIfStuck }: Pick<Follow,
  'messagesContainerRef' | 'stickToBottomRef' | 'scrollToBottomImmediateIfStuck'>, key?: string, loading?: boolean) {
  useEffect(() => {
    const container = messagesContainerRef.current
    if (!container) return
    // Stop following before a trackpad/touch gesture is applied by the browser.
    // Passive listeners leave native scrolling (including nested content) alone.
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && event.deltaY < 0 && Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        stickToBottomRef.current = false
      }
    }
    let touchY: number | undefined
    const onTouchStart = (event: TouchEvent) => {
      touchY = event.touches.length === 1 ? event.touches[0].clientY : undefined
    }
    const onTouchMove = (event: TouchEvent) => {
      const nextY = event.touches.length === 1 ? event.touches[0].clientY : undefined
      if (touchY !== undefined && nextY !== undefined && nextY > touchY) stickToBottomRef.current = false
      touchY = nextY
    }
    container.addEventListener('wheel', onWheel, { passive: true })
    container.addEventListener('touchstart', onTouchStart, { passive: true })
    container.addEventListener('touchmove', onTouchMove, { passive: true })
    return () => {
      container.removeEventListener('wheel', onWheel)
      container.removeEventListener('touchstart', onTouchStart)
      container.removeEventListener('touchmove', onTouchMove)
    }
  }, [key, loading, messagesContainerRef, stickToBottomRef])

  // Images and other async content can grow without a React render.
  useEffect(() => {
    const container = messagesContainerRef.current
    if (!container) return
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(scrollToBottomImmediateIfStuck)
    observer.observe(container)
    if (container.firstElementChild) observer.observe(container.firstElementChild)
    return () => observer.disconnect()
  }, [key, loading, messagesContainerRef, scrollToBottomImmediateIfStuck])

}
