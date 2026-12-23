import React, { useCallback, useLayoutEffect } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useMessageScroll, useMessageScrollEffects } from '@/app/components/simple-messages-view/use-message-scroll'
import type { InstanceLog } from '@/app/components/simple-messages-view/types'

const log = (id: string): InstanceLog => ({
  id, log_type: 'agent_action', level: 'info', message: id,
  created_at: '2026-09-30T10:00:00Z',
})

interface HarnessProps {
  instanceId?: string
  logs?: InstanceLog[]
  loading?: boolean
  loadingPlans?: boolean
  loadingMore?: boolean
  hasMore?: boolean
  height?: number
  viewport?: number
  loadMore?: () => Promise<void>
  onLayout?: (top: number) => void
  rowOffsets?: Record<string, number>
  composerHeight?: number
}

const noOp = () => {}
const noLoad = async () => {}
const initialLogs = [log('latest')]

function Harness({ instanceId = 'robot-a', logs = initialLogs, loading = false,
  loadingPlans = false, loadingMore = false, hasMore = true, height = 2000,
  viewport = 500, loadMore = noLoad, onLayout = noOp, rowOffsets, composerHeight = 200 }: HarnessProps) {
  const activeRobotInstance = { id: instanceId, status: 'completed' }
  const scroll = useMessageScroll(activeRobotInstance, noOp)
  const { messagesContainerRef, bottomContainerRef, showJumpToLatest, jumpToLatestLogs } = scroll
  const { handleScroll, loadEarlier } = useMessageScrollEffects({
    ...scroll, activeRobotInstance, logs, isLoadingLogs: loading,
    isLoadingPlans: loadingPlans, isLoadingMore: loadingMore,
    hasMoreLogs: hasMore, loadMoreLogs: loadMore,
  })
  const attachContainer = useCallback((node: HTMLDivElement | null) => {
    messagesContainerRef.current = node
    if (!node) return
    let top = node.scrollTop
    Object.defineProperties(node, {
      scrollHeight: { configurable: true, get: () => height },
      clientHeight: { configurable: true, get: () => viewport },
      scrollTop: {
        configurable: true, get: () => top,
        set: (value: number) => { top = Math.max(0, Math.min(value, node.scrollHeight - node.clientHeight)) },
      },
    })
    node.scrollTo = jest.fn((options?: ScrollToOptions | number, y?: number) => {
      node.scrollTop = typeof options === 'number' ? y ?? 0 : options?.top ?? 0
    })
  }, [messagesContainerRef, height, viewport])

  const attachComposer = useCallback((node: HTMLDivElement | null) => {
    bottomContainerRef.current = node
    if (node) node.getBoundingClientRect = () => ({ height: composerHeight } as DOMRect)
  }, [bottomContainerRef, composerHeight])

  useLayoutEffect(() => {
    if (!loading) onLayout(scroll.messagesContainerRef.current?.scrollTop ?? -1)
  })

  return <>
    {!loading && <div data-testid="messages" ref={attachContainer} onScroll={handleScroll}>
      <div>{logs.map(entry => <p key={entry.id}
        data-timeline-item-id={rowOffsets ? entry.id : undefined}
        ref={node => {
          if (!node || !rowOffsets) return
          node.getBoundingClientRect = () => ({
            top: rowOffsets[entry.id] - (messagesContainerRef.current?.scrollTop ?? 0),
            bottom: rowOffsets[entry.id] + 40 - (messagesContainerRef.current?.scrollTop ?? 0),
          } as DOMRect)
        }}
      >{entry.message}</p>)}</div>
    </div>}
    {!loading && <div ref={attachComposer} data-testid="composer" />}
    <output data-testid="bottom-padding">{scroll.bottomPadding}</output>
    <button onClick={scroll.scrollToBottom}>Send</button>
    <button onClick={loadEarlier}>Earlier</button>
    <button onClick={scroll.scrollToBottomImmediateIfStuck}>Refresh logs</button>
    {showJumpToLatest && <button onClick={jumpToLatestLogs}>Latest</button>}
  </>
}

function moveTo(top: number) {
  const container = screen.getByTestId('messages')
  container.scrollTop = top
  fireEvent.scroll(container)
  return container
}

describe('robot message scroll', () => {
  const originalResizeObserver = globalThis.ResizeObserver
  let observers: Array<{ callback: ResizeObserverCallback; targets: Set<Element>; observer: ResizeObserver }>

  function resize(target: Element) {
    act(() => {
      for (const item of observers) {
        if (item.targets.has(target)) item.callback([{ target } as ResizeObserverEntry], item.observer)
      }
    })
  }

  beforeEach(() => {
    jest.useFakeTimers()
    observers = []
    globalThis.ResizeObserver = class {
      targets = new Set<Element>()
      constructor(callback: ResizeObserverCallback) {
        observers.push({ callback, targets: this.targets, observer: this })
      }
      observe(target: Element) { this.targets.add(target) }
      unobserve(target: Element) { this.targets.delete(target) }
      disconnect() { this.targets.clear() }
    }
  })

  afterEach(() => {
    jest.clearAllTimers()
    jest.useRealTimers()
    globalThis.ResizeObserver = originalResizeObserver
  })

  it('lands on the latest cached logs before paint, including instance switches', () => {
    const onLayout = jest.fn()
    const { rerender } = render(<Harness onLayout={onLayout} />)
    expect(onLayout.mock.calls[0]).toEqual([1500])

    moveTo(600)
    expect(screen.getByRole('button', { name: 'Latest' })).toBeInTheDocument()
    onLayout.mockClear()
    rerender(<Harness instanceId="robot-b" onLayout={onLayout} />)
    expect(onLayout.mock.calls[0]).toEqual([1500])
    expect(screen.queryByRole('button', { name: 'Latest' })).not.toBeInTheDocument()
  })

  it('does not let delayed initial or plan loading snaps override an upward scroll', () => {
    const { rerender } = render(<Harness loading loadingPlans />)
    rerender(<Harness loadingPlans />)
    expect(screen.getByTestId('messages').scrollTop).toBe(1500)
    moveTo(700)
    rerender(<Harness />)
    act(() => { jest.advanceTimersByTime(250) })
    expect(screen.getByTestId('messages').scrollTop).toBe(700)
  })

  it('never fetches history for initial, stationary, or downward scroll events', async () => {
    const loadMore = jest.fn().mockResolvedValue(undefined)
    render(<Harness height={550} loadMore={loadMore} />)
    fireEvent.scroll(screen.getByTestId('messages'))
    expect(loadMore).not.toHaveBeenCalled()

    moveTo(20)
    expect(loadMore).toHaveBeenCalledTimes(1)
    await act(async () => { jest.advanceTimersByTime(100) })
    loadMore.mockClear()
    moveTo(30)
    fireEvent.scroll(screen.getByTestId('messages'))
    expect(loadMore).not.toHaveBeenCalled()
  })

  it('requests one older page near the top and preserves the view when it is prepended', async () => {
    let resolvePage!: () => void
    const loadMore = jest.fn(() => new Promise<void>(resolve => { resolvePage = resolve }))
    const { rerender } = render(<Harness loadMore={loadMore} />)
    moveTo(300)
    expect(loadMore).not.toHaveBeenCalled()
    moveTo(80)
    moveTo(60)
    expect(loadMore).toHaveBeenCalledTimes(1)

    // Simulate the DOM growing before the layout effects of the prepend commit.
    const container = screen.getByTestId('messages')
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 2600 })
    await act(async () => {
      resolvePage()
      rerender(<Harness logs={[log('older'), ...initialLogs]} loadMore={loadMore} />)
    })
    expect(container.scrollTop).toBe(660)
    fireEvent.scroll(container)
    expect(loadMore).toHaveBeenCalledTimes(1)
  })

  it('allows a manual retry at the top without overlapping an automatic request', async () => {
    const loadMore = jest.fn().mockRejectedValueOnce(new Error('Timeout')).mockResolvedValue(undefined)
    const { rerender } = render(<Harness loadMore={loadMore} />)
    const earlier = screen.getByRole('button', { name: 'Earlier' })
    const container = moveTo(0)
    fireEvent.click(earlier)
    expect(loadMore).toHaveBeenCalledTimes(1)
    await act(async () => {})
    expect(container.scrollTop).toBe(0)

    await act(async () => {
      fireEvent.click(earlier)
      rerender(<Harness logs={[log('older'), ...initialLogs]} height={2600} loadMore={loadMore} />)
    })
    expect(loadMore).toHaveBeenCalledTimes(2)
    expect(container.scrollTop).toBe(600)
  })

  it('allows paging from a short history without following incoming messages', async () => {
    const loadMore = jest.fn().mockResolvedValue(undefined)
    const { rerender } = render(<Harness height={500} loadMore={loadMore} />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Earlier' }))
      rerender(<Harness height={900} logs={[log('old'), ...initialLogs]} loadMore={loadMore} />)
    })
    expect(loadMore).toHaveBeenCalledTimes(1)
    rerender(<Harness height={1200} logs={[log('old'), ...initialLogs, log('new')]} loadMore={loadMore} />)
    expect(screen.getByTestId('messages').scrollTop).toBe(400)
  })

  it('ignores a pending history response after switching instances', async () => {
    let resolvePage!: () => void
    const loadMore = jest.fn(() => new Promise<void>(resolve => { resolvePage = resolve }))
    const { rerender } = render(<Harness loadMore={loadMore} />)
    moveTo(80)
    rerender(<Harness instanceId="robot-b" loadMore={loadMore} />)
    moveTo(500)
    Object.defineProperty(screen.getByTestId('messages'), 'scrollHeight', { configurable: true, value: 3000 })
    await act(async () => { resolvePage() })
    act(() => { jest.advanceTimersByTime(250) })
    expect(screen.getByTestId('messages').scrollTop).toBe(500)
  })

  it('follows new logs only at the bottom and resumes following through Latest', () => {
    const { rerender } = render(<Harness />)
    const container = moveTo(800)
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 2400 })
    rerender(<Harness logs={[...initialLogs, log('new')]} />)
    act(() => { jest.advanceTimersByTime(250) })
    expect(container.scrollTop).toBe(800)

    fireEvent.click(screen.getByRole('button', { name: 'Latest' }))
    expect(container.scrollTop).toBe(1900)
    expect(screen.queryByRole('button', { name: 'Latest' })).not.toBeInTheDocument()
  })

  it('does not paginate once there are no older logs', () => {
    const loadMore = jest.fn().mockResolvedValue(undefined)
    render(<Harness hasMore={false} loadMore={loadMore} />)
    moveTo(0)
    expect(loadMore).not.toHaveBeenCalled()
  })

  it('still detects upward movement when a render or resize precedes the scroll event', async () => {
    const loadMore = jest.fn().mockResolvedValue(undefined)
    const { rerender } = render(<Harness loadMore={loadMore} />)
    const container = moveTo(300)
    container.scrollTop = 0
    rerender(<Harness logs={[...initialLogs, log('new')]} loadMore={loadMore} />)
    resize(container)
    fireEvent.scroll(container)
    expect(loadMore).toHaveBeenCalledTimes(1)
    await act(async () => {})
  })

  it('anchors the visible row through loading transitions and simultaneous tail growth', async () => {
    let resolvePage!: () => void
    const loadMore = jest.fn(() => new Promise<void>(resolve => { resolvePage = resolve }))
    const { rerender } = render(<Harness loadMore={loadMore} rowOffsets={{ latest: 200 }} />)
    const container = moveTo(80)
    rerender(<Harness loadMore={loadMore} loadingMore rowOffsets={{ latest: 200 }} />)
    moveTo(60)
    expect(loadMore).toHaveBeenCalledTimes(1)

    // Tail growth must not count as prepended history when restoring the viewport.
    const nextLogs = [log('older'), ...initialLogs, log('new')]
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 3000 })
    rerender(<Harness logs={nextLogs} loadingMore loadMore={loadMore}
      rowOffsets={{ older: 200, latest: 800, new: 2400 }} />)
    expect(container.scrollTop).toBe(60)
    await act(async () => {
      resolvePage()
      rerender(<Harness logs={nextLogs} loadMore={loadMore}
        rowOffsets={{ older: 200, latest: 800, new: 2400 }} />)
    })
    expect(container.scrollTop).toBe(660)
    expect(screen.getByText('latest').getBoundingClientRect().top).toBe(140)
    fireEvent.scroll(container)
    expect(loadMore).toHaveBeenCalledTimes(1)
  })

  it('follows asynchronous content and composer resizing only while pinned', () => {
    const loadMore = jest.fn().mockResolvedValue(undefined)
    render(<Harness loadMore={loadMore} />)
    const container = screen.getByTestId('messages')
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 2400 })
    resize(container.firstElementChild!)
    expect(container.scrollTop).toBe(1900)
    fireEvent.scroll(container)
    expect(loadMore).not.toHaveBeenCalled()

    moveTo(600)
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 2800 })
    resize(container.firstElementChild!)
    resize(screen.getByTestId('composer'))
    expect(container.scrollTop).toBe(600)
    fireEvent.click(screen.getByRole('button', { name: 'Latest' }))
    expect(container.scrollTop).toBe(2300)
  })

  it('reconnects resize observers after loading and cleans them up on instance changes', () => {
    const { rerender, unmount } = render(<Harness loading />)
    expect(observers).toHaveLength(0)
    rerender(<Harness />)
    const firstObservers = [...observers]
    expect(firstObservers).toHaveLength(2)
    rerender(<Harness instanceId="robot-b" />)
    expect(firstObservers.every(item => item.targets.size === 0)).toBe(true)
    expect(observers.slice(2).every(item => item.targets.size > 0)).toBe(true)
    unmount()
    expect(observers.every(item => item.targets.size === 0)).toBe(true)
  })

  it('reserves the composer height before paint without waiting for ResizeObserver', () => {
    const { rerender } = render(<Harness composerHeight={400} />)
    expect(screen.getByTestId('bottom-padding')).toHaveTextContent('424')
    rerender(<Harness composerHeight={250} />)
    expect(screen.getByTestId('bottom-padding')).toHaveTextContent('274')
  })

  it('resumes following on send without an intermediate smooth scroll or a pinned duplicate', () => {
    render(<Harness />)
    const container = moveTo(600)
    expect(screen.getByRole('button', { name: 'Latest' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(container.scrollTo).not.toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }))
    fireEvent.scroll(container)
    expect(container.scrollTop).toBe(1500)
    expect(screen.queryByRole('button', { name: 'Latest' })).not.toBeInTheDocument()
  })

  it.each([900, 400])('does not mistake a browser bottom clamp at height %s for reading history', height => {
    render(<Harness />)
    const container = screen.getByTestId('messages')
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: height })
    // The browser clamps scrollTop before delivering resize notifications.
    container.scrollTop = container.scrollTop
    fireEvent.scroll(container)
    expect(container.scrollTop).toBe(Math.max(0, height - 500))
    expect(screen.queryByRole('button', { name: 'Latest' })).not.toBeInTheDocument()
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 1200 })
    resize(container.firstElementChild!)
    expect(container.scrollTop).toBe(700)
  })

  it.each(['render', 'resize', 'refresh'])('preserves the first upward movement before its scroll event on %s', trigger => {
    const { rerender } = render(<Harness />)
    const container = screen.getByTestId('messages')
    container.scrollTop = 1480
    if (trigger === 'render') rerender(<Harness />)
    if (trigger === 'resize') resize(container)
    if (trigger === 'refresh') fireEvent.click(screen.getByRole('button', { name: 'Refresh logs' }))
    expect(container.scrollTop).toBe(1480)
    fireEvent.scroll(container)
    // Leaving follow mode and showing Latest are separate decisions.
    expect(screen.queryByRole('button', { name: 'Latest' })).not.toBeInTheDocument()
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 2400 })
    resize(container.firstElementChild!)
    expect(container.scrollTop).toBe(1480)
    expect(screen.getByRole('button', { name: 'Latest' })).toBeInTheDocument()
  })

  it('does not rewrite scrollTop on unchanged renders or resize notifications', () => {
    const { rerender } = render(<Harness />)
    const container = screen.getByTestId('messages')
    const writeTop = jest.spyOn(container, 'scrollTop', 'set')
    rerender(<Harness />)
    resize(container)
    resize(container.firstElementChild!)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh logs' }))
    expect(writeTop).not.toHaveBeenCalled()
  })

  it('settles when consecutive composer measurements differ by a fraction of a pixel', () => {
    const { rerender } = render(<Harness />)
    const composer = screen.getByTestId('composer')
    let reads = 0
    composer.getBoundingClientRect = () => ({ height: ++reads % 2 ? 200.125 : 200.25 } as DOMRect)
    rerender(<Harness />)
    resize(composer)
    expect(screen.getByTestId('bottom-padding')).toHaveTextContent('225')
  })

  it.each(['wheel', 'touch'])('suspends following on upward %s intent before the browser moves', gesture => {
    const { rerender } = render(<Harness />)
    const container = screen.getByTestId('messages')
    if (gesture === 'wheel') fireEvent.wheel(container, { deltaY: -30 })
    else {
      fireEvent.touchStart(container, { touches: [{ clientY: 200 }] })
      fireEvent.touchMove(container, { touches: [{ clientY: 230 }] })
    }
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 2400 })
    rerender(<Harness />)
    resize(container.firstElementChild!)
    expect(container.scrollTop).toBe(1500)
    expect(screen.getByRole('button', { name: 'Latest' })).toBeInTheDocument()
    moveTo(1900)
    expect(screen.queryByRole('button', { name: 'Latest' })).not.toBeInTheDocument()
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 2600 })
    resize(container.firstElementChild!)
    expect(container.scrollTop).toBe(2100)
  })

  it('does not treat Safari bottom overscroll rebound as leaving the bottom', () => {
    const { rerender } = render(<Harness />)
    const container = screen.getByTestId('messages')
    Object.defineProperty(container, 'scrollTop', { configurable: true, writable: true, value: 1540 })
    fireEvent.scroll(container)
    container.scrollTop = 1500
    fireEvent.scroll(container)
    expect(screen.queryByRole('button', { name: 'Latest' })).not.toBeInTheDocument()
    rerender(<Harness />)
    expect(screen.queryByRole('button', { name: 'Latest' })).not.toBeInTheDocument()
  })

  it.each(['render', 'resize', 'scroll'])('hides Latest after a viewport resize with no scrollTop change on %s', trigger => {
    const { rerender } = render(<Harness />)
    const container = moveTo(1000)
    expect(screen.getByRole('button', { name: 'Latest' })).toBeInTheDocument()
    Object.defineProperty(container, 'clientHeight', { configurable: true, value: 1000 })
    if (trigger === 'render') rerender(<Harness />)
    if (trigger === 'resize') resize(container)
    if (trigger === 'scroll') fireEvent.scroll(container)
    expect(screen.queryByRole('button', { name: 'Latest' })).not.toBeInTheDocument()
    expect(container.scrollTop).toBe(1000)
  })

  it('keeps Latest hidden for a small upward scroll but does not resume following on a stationary event', () => {
    render(<Harness />)
    const container = moveTo(1480)
    fireEvent.scroll(container)
    expect(screen.queryByRole('button', { name: 'Latest' })).not.toBeInTheDocument()
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 2500 })
    resize(container.firstElementChild!)
    expect(container.scrollTop).toBe(1480)
    expect(screen.getByRole('button', { name: 'Latest' })).toBeInTheDocument()
  })

  it.each([
    { deltaY: -30, ctrlKey: true },
    { deltaY: -10, deltaX: 100 },
    { deltaY: 30 },
  ])('does not detach for a zoom, horizontal or downward wheel gesture: %j', event => {
    render(<Harness />)
    const container = screen.getByTestId('messages')
    fireEvent.wheel(container, event)
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 2300 })
    resize(container.firstElementChild!)
    expect(container.scrollTop).toBe(1800)
    expect(screen.queryByRole('button', { name: 'Latest' })).not.toBeInTheDocument()
  })

  it('reattaches gesture listeners after loading and removes them from a retired container', () => {
    const { rerender } = render(<Harness />)
    const oldContainer = screen.getByTestId('messages')
    rerender(<Harness loading />)
    rerender(<Harness />)
    const container = screen.getByTestId('messages')
    fireEvent.wheel(oldContainer, { deltaY: -30 })
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 2300 })
    resize(container.firstElementChild!)
    expect(container.scrollTop).toBe(1800)
    fireEvent.wheel(container, { deltaY: -30 })
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 2600 })
    resize(container.firstElementChild!)
    expect(container.scrollTop).toBe(1800)
    expect(screen.getByRole('button', { name: 'Latest' })).toBeInTheDocument()
  })
})