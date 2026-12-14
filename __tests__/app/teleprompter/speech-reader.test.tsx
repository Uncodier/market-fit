import { act, fireEvent, render, screen } from '@testing-library/react'
import { Reader } from '@/app/teleprompter/Reader'

jest.mock('@/app/assets/actions', () => ({}))

class BrowserRecognition {
  static instances: BrowserRecognition[] = []
  lang = ''
  continuous = false
  interimResults = false
  onstart: (() => void) | null = null
  onresult: ((event: { results: Array<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  start = jest.fn(() => this.onstart?.())
  abort = jest.fn()

  constructor() { BrowserRecognition.instances.push(this) }

  emit(...phrases: Array<[string, boolean]>) {
    act(() => this.onresult?.({ results: phrases.map(([transcript, isFinal]) => ({ isFinal, 0: { transcript } })) }))
  }
}

const previousConstructor = Object.getOwnPropertyDescriptor(window, 'webkitSpeechRecognition')
const previousObserver = Object.getOwnPropertyDescriptor(window, 'ResizeObserver')

beforeEach(() => {
  BrowserRecognition.instances = []
  Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, value: BrowserRecognition })
  Object.defineProperty(window, 'ResizeObserver', { configurable: true, value: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } })
})

afterEach(() => {
  if (previousConstructor) Object.defineProperty(window, 'webkitSpeechRecognition', previousConstructor)
  else Reflect.deleteProperty(window, 'webkitSpeechRecognition')
  if (previousObserver) Object.defineProperty(window, 'ResizeObserver', previousObserver)
  else Reflect.deleteProperty(window, 'ResizeObserver')
  jest.useRealTimers()
})

const button = (name: string) => screen.getByRole('button', { name })
const playbackMode = () => screen.getByRole('combobox', { name: 'Playback mode' })
const progress = () => screen.getByRole('progressbar', { name: 'Script progress' })

function selectSpeech(script = 'Hola mundo. Gracias por estar aquí.') {
  const view = render(<Reader initialText={script} />)
  fireEvent.click(button('Teleprompter settings'))
  expect(playbackMode()).toHaveValue('timed')
  fireEvent.change(playbackMode(), { target: { value: 'speech' } })
  return view
}

it('starts explicitly, follows matched words without a timer, and releases the mic at the end', () => {
  jest.useFakeTimers()
  selectSpeech()
  fireEvent.change(screen.getByRole('combobox', { name: 'Speech language' }), { target: { value: 'es-MX' } })
  fireEvent.click(button('Close'))
  expect(screen.queryByRole('progressbar', { name: 'Reading time' })).not.toBeInTheDocument()
  expect(screen.queryByText('Est. Total')).not.toBeInTheDocument()
  expect(BrowserRecognition.instances).toHaveLength(0)
  fireEvent.keyDown(window, { code: 'Space' })
  const [recognition] = BrowserRecognition.instances
  expect(recognition).toMatchObject({ lang: 'es-MX', continuous: true, interimResults: true })
  expect(screen.getByRole('status')).toHaveTextContent('Listening')
  expect(button('Record video + audio')).toBeEnabled()
  act(() => jest.advanceTimersByTime(5000))
  expect(progress()).toHaveAttribute('aria-valuenow', '0')
  recognition.emit(['hola mundo', false])
  expect(progress()).toHaveAttribute('aria-valuenow', '2')
  act(() => jest.advanceTimersByTime(5000))
  expect(progress()).toHaveAttribute('aria-valuenow', '2')
  recognition.emit(['hola', false])
  expect(progress()).toHaveAttribute('aria-valuenow', '1')
  recognition.emit(['hola mundo', true], ['gracias', false])
  expect(progress()).toHaveAttribute('aria-valuenow', '3')
  recognition.emit(['hola mundo', true], ['gracias por estar aqui', true])
  expect(progress()).toHaveAttribute('aria-valuenow', '6')
  expect(recognition.abort).toHaveBeenCalledTimes(1)
  expect(button('Start listening')).toBeEnabled()
  fireEvent.click(button('Restart from beginning'))
  expect(progress()).toHaveAttribute('aria-valuenow', '0')
})

it('resumes from the same position after a pause and cancels a pending restart when switching modes', () => {
  jest.useFakeTimers()
  selectSpeech('go go go stop')
  fireEvent.click(button('Start listening'))
  const [first] = BrowserRecognition.instances
  first.emit(['go', true])
  first.emit(['go', true])
  expect(progress()).toHaveAttribute('aria-valuenow', '1')
  const lateResult = first.onresult
  fireEvent.click(button('Pause listening'))
  expect(first.abort).toHaveBeenCalledTimes(1)
  act(() => lateResult?.({ results: [{ isFinal: true, 0: { transcript: 'go go go stop' } }] }))
  expect(progress()).toHaveAttribute('aria-valuenow', '1')
  fireEvent.click(button('Start listening'))
  const second = BrowserRecognition.instances[1]
  second.emit(['go', true])
  expect(progress()).toHaveAttribute('aria-valuenow', '2')
  act(() => second.onend?.())
  act(() => jest.advanceTimersByTime(250))
  const third = BrowserRecognition.instances[2]
  third.emit(['go', true])
  expect(progress()).toHaveAttribute('aria-valuenow', '3')
  act(() => third.onend?.())
  fireEvent.change(playbackMode(), { target: { value: 'timed' } })
  act(() => jest.advanceTimersByTime(500))
  expect(BrowserRecognition.instances).toHaveLength(3)
  expect(screen.getByRole('progressbar', { name: 'Reading time' })).toBeInTheDocument()
  expect(button('Play')).toBeEnabled()
})

it('offers a timed fallback after microphone denial and stops listening on unmount', () => {
  const view = selectSpeech()
  fireEvent.click(button('Start listening'))
  const [first] = BrowserRecognition.instances
  act(() => first.onerror?.({ error: 'not-allowed' }))
  expect(first.abort).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('alert')).toHaveTextContent('Allow microphone access')
  fireEvent.click(button('Start listening'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  const second = BrowserRecognition.instances[1]
  view.unmount()
  expect(second.abort).toHaveBeenCalledTimes(1)
})

it('keeps Timed available when the browser does not support speech recognition', () => {
  Reflect.deleteProperty(window, 'webkitSpeechRecognition')
  render(<Reader initialText="Hello world." />)
  fireEvent.click(button('Teleprompter settings'))
  expect(screen.getByRole('option', { name: 'Speech Tracking' })).toBeDisabled()
  expect(playbackMode()).toHaveAccessibleDescription(/unavailable in this browser/)
  fireEvent.click(button('Play'))
  expect(button('Pause')).toBeEnabled()
})

it('pauses on manual scrolling and when opening the script editor', () => {
  selectSpeech()
  fireEvent.click(button('Close'))
  fireEvent.click(button('Start listening'))
  const viewport = screen.getByRole('region', { name: 'Script' })
  viewport.scrollTop = 100
  fireEvent.scroll(viewport)
  expect(BrowserRecognition.instances[0].abort).toHaveBeenCalledTimes(1)
  expect(viewport.scrollTop).toBe(100)
  fireEvent.click(button('Start listening'))
  fireEvent.click(button('Edit script'))
  expect(BrowserRecognition.instances[1].abort).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})

it('keeps the visible position when switching between Timed and Speech Tracking', () => {
  const { getByRole } = render(<Reader initialText="A script long enough for a scroll position." />)
  const viewport = getByRole('region', { name: 'Script' })
  Object.defineProperties(viewport, { clientHeight: { value: 500 }, scrollHeight: { value: 1000 } })
  fireEvent.click(button('Teleprompter settings'))
  fireEvent.change(playbackMode(), { target: { value: 'speech' } })
  viewport.scrollTop = 250
  fireEvent.scroll(viewport)
  fireEvent.change(playbackMode(), { target: { value: 'timed' } })
  expect(viewport.scrollTop).toBe(250)
  fireEvent.change(playbackMode(), { target: { value: 'speech' } })
  expect(viewport.scrollTop).toBe(250)
  fireEvent.click(button('Restart from beginning'))
  expect(viewport.scrollTop).toBe(0)
})