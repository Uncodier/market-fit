import { act, fireEvent, render } from '@testing-library/react'
import { usePlayback } from '@/app/teleprompter/use-playback'

let now = 0
let frames: Map<number, FrameRequestCallback>

beforeEach(() => {
  now = 0
  frames = new Map()
  let id = 0
  jest.spyOn(performance, 'now').mockImplementation(() => now)
  jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
    frames.set(++id, callback)
    return id
  })
  jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
})

afterEach(() => jest.restoreAllMocks())

function frame(ms: number) {
  now += ms
  act(() => {
    const pending = Array.from(frames.values())
    frames.clear()
    pending.forEach(callback => callback(now))
  })
}

function setup(words = 150, speed = 100) {
  let playback: ReturnType<typeof usePlayback>
  function Reader(props: { words: number; speed: number }) {
    playback = usePlayback(props.words, props.speed)
    return <div ref={playback.scrollContainerRef} />
  }
  const view = render(<Reader words={words} speed={speed} />)
  const node = view.container.firstElementChild as HTMLDivElement
  const resize = (height: number, viewport: number) => {
    Object.defineProperties(node, {
      scrollHeight: { configurable: true, value: height },
      clientHeight: { configurable: true, value: viewport },
    })
  }
  resize(800, 200)
  fireEvent(window, new Event('resize'))
  return {
    node, resize, unmount: view.unmount,
    get state() { return playback },
    toggle: () => act(() => playback.toggleScrolling()),
    reset: () => act(() => playback.resetScroll()),
    update: (words: number, speed: number) => view.rerender(<Reader words={words} speed={speed} />),
  }
}

test('starting for capture resumes a pause without toggling or resetting an active read', () => {
  const p = setup()
  act(p.state.startScrolling)
  frame(5000)
  act(p.state.startScrolling)
  frame(5000)
  expect(p.state).toMatchObject({ elapsedTime: 10, isScrolling: true })
  p.toggle()
  frame(5000)
  act(p.state.startScrolling)
  frame(1000)
  expect(p.state).toMatchObject({ elapsedTime: 11, isScrolling: true })
})

test('speed changes apply only to the unread part, including between animation frames', () => {
  const p = setup()
  expect(p.state.totalSeconds).toBe(60)
  p.toggle()
  frame(5_500)
  expect(p.state.elapsedTime).toBe(5)
  expect(p.node.scrollTop).toBeCloseTo(55)
  now += 4_500
  p.update(150, 200)
  expect(p.node.scrollTop).toBeCloseTo(100)
  expect(p.state).toMatchObject({ elapsedTime: 10, totalSeconds: 35 })
  frame(30_000)
  expect(p.node.scrollTop).toBe(600)
  expect(p.state).toMatchObject({ isScrolling: false, elapsedTime: 35, totalSeconds: 35 })
  expect(frames.size).toBe(0)
  p.toggle()
  expect(p.node.scrollTop).toBe(0)
  expect(p.state).toMatchObject({ isScrolling: true, elapsedTime: 0, totalSeconds: 30 })
})

test('pause settles the current frame; resume excludes idle time; reset cancels playback', () => {
  const p = setup(75, 50)
  p.toggle()
  now += 12_500
  p.toggle()
  frame(90_000)
  expect(p.state).toMatchObject({ elapsedTime: 12, totalSeconds: 60, isScrolling: false })
  expect(p.node.scrollTop).toBeCloseTo(125)
  p.toggle()
  frame(7_500)
  expect(p.state.elapsedTime).toBe(20)
  expect(p.node.scrollTop).toBeCloseTo(200)
  p.reset()
  expect(frames.size).toBe(0)
  expect(p.node.scrollTop).toBe(0)
  expect(p.state).toMatchObject({ isScrolling: false, elapsedTime: 0, totalSeconds: 60 })
})

test('reflow projects normalized progress onto the new range while playing or paused', () => {
  const p = setup()
  p.toggle()
  frame(15_000)
  p.resize(1350, 150)
  frame(15_000)
  expect(p.node.scrollTop).toBe(600)
  p.toggle()
  p.resize(1250, 250)
  fireEvent(window, new Event('resize'))
  expect(p.node.scrollTop).toBe(500)
  expect(p.state).toMatchObject({ elapsedTime: 30, totalSeconds: 60 })
})

test('manual seeks update remaining time without rewriting active elapsed time', () => {
  const p = setup()
  p.node.scrollTop = 300
  fireEvent.scroll(p.node)
  expect(p.state).toMatchObject({ elapsedTime: 0, totalSeconds: 30 })
  p.toggle()
  frame(10_000)
  expect(p.node.scrollTop).toBeCloseTo(400)
  p.node.scrollTop = 150
  fireEvent.scroll(p.node)
  expect(p.state).toMatchObject({ elapsedTime: 10, totalSeconds: 55 })
  p.node.scrollTop = 600
  fireEvent.scroll(p.node)
  expect(p.state).toMatchObject({ elapsedTime: 10, totalSeconds: 10, isScrolling: false })
})

test('empty scripts do not start; unmount cancels a pending frame', () => {
  const p = setup(0)
  p.toggle()
  expect(p.state).toMatchObject({ elapsedTime: 0, totalSeconds: 0, isScrolling: false })
  p.update(150, 100)
  p.toggle()
  expect(frames.size).toBe(1)
  p.unmount()
  expect(frames.size).toBe(0)
})

test('a fractional final second keeps the same displayed ETA at completion', () => {
  const p = setup(2)
  expect(p.state.totalSeconds).toBe(1)
  p.toggle()
  frame(450)
  expect(p.state).toMatchObject({ elapsedTime: 0, totalSeconds: 1, isScrolling: true })
  frame(350)
  expect(p.state).toMatchObject({ elapsedTime: 1, totalSeconds: 1, isScrolling: false })
})