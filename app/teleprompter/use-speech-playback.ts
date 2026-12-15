import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { matchSpeech, type ScriptWord } from './speech-matching'
import { centerScriptWord, scriptCursorAtViewport } from './speech-viewport'

type RecognitionResult = { isFinal: boolean; 0?: { transcript: string } }
type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  start(): void
  abort(): void
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}

const unavailable = 'Speech tracking is unavailable in this browser. Choose Timed playback instead.'
const interrupted = 'Speech tracking stopped. Try again or switch to Timed playback.'

function recognitionConstructor() {
  const browser = window as SpeechWindow
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition
}

const subscribe = () => () => {}
const availableOnClient = () => window.isSecureContext !== false && Boolean(recognitionConstructor())
const availableOnServer = () => true

function stopEngine(engine?: Recognition) {
  if (!engine) return
  engine.onstart = engine.onresult = engine.onerror = engine.onend = null
  engine.abort()
}

type Session = { engine?: Recognition; restart?: ReturnType<typeof setTimeout> }

function disposeSession(session: Session | null) {
  if (!session) return
  clearTimeout(session.restart)
  stopEngine(session.engine)
}

export function useSpeechPlayback(
  words: readonly ScriptWord[],
  language: string,
  viewportRef: RefObject<HTMLDivElement | null>,
  scriptRef: RefObject<HTMLDivElement | null>,
) {
  const available = useSyncExternalStore(subscribe, availableOnClient, availableOnServer)
  const [status, setStatus] = useState<'idle' | 'starting' | 'listening'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [readWords, setReadWords] = useState(0)
  const active = useRef<Session | null>(null)
  const cursor = useRef(0)
  const trackedTop = useRef<number | null>(null)

  const release = useCallback(() => {
    const session = active.current
    active.current = null
    disposeSession(session)
  }, [])

  const pause = useCallback(() => {
    release()
    setStatus('idle')
  }, [release])

  const reset = useCallback(() => {
    pause()
    cursor.current = 0
    trackedTop.current = null
    setReadWords(0)
    setError(null)
  }, [pause])

  useEffect(() => {
    const stopWhenHidden = () => { if (document.hidden) pause() }
    document.addEventListener('visibilitychange', stopWhenHidden)
    window.addEventListener('pagehide', pause)
    return () => {
      document.removeEventListener('visibilitychange', stopWhenHidden)
      window.removeEventListener('pagehide', pause)
      release()
    }
  }, [pause, release])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    // A deliberate manual scroll pauses listening. The next start seeks to that line.
    const onScroll = () => {
      if (active.current && viewport.scrollTop !== trackedTop.current) pause()
    }
    viewport.addEventListener('scroll', onScroll, { passive: true })
    return () => viewport.removeEventListener('scroll', onScroll)
  }, [pause, viewportRef])

  const toggle = useCallback(() => {
    if (active.current) return pause()
    const viewport = viewportRef.current, script = scriptRef.current
    if (!viewport || !script || !words.length) return
    const Speech = recognitionConstructor()
    if (!available || !Speech) { setError(unavailable); return }

    if (trackedTop.current !== viewport.scrollTop) cursor.current = scriptCursorAtViewport(viewport, script, words)
    else if (cursor.current >= words.length) {
      cursor.current = 0
      viewport.scrollTop = 0
    }
    trackedTop.current = viewport.scrollTop
    setReadWords(cursor.current)
    setError(null)
    setStatus('starting')
    const session: Session = {}
    active.current = session
    let earlyEnds = 0

    function fail(message: string) {
      pause()
      setError(message)
    }

    const follow = (next: number) => {
      if (next === cursor.current) return
      cursor.current = next
      setReadWords(next)
      centerScriptWord(viewport, script, words[Math.max(0, next - 1)])
      trackedTop.current = viewport.scrollTop
    }

    function listen() {
      if (active.current !== session || !Speech) return
      try {
        const engine = new Speech()
        session.engine = engine
        const startedAt = performance.now()
        let committed = cursor.current
        let finalized = 0
        let heardResult = false
        const current = () => active.current === session && session.engine === engine
        engine.lang = language || navigator.language
        engine.continuous = true
        engine.interimResults = true
        engine.onstart = () => { if (current()) setStatus('listening') }
        engine.onresult = ({ results }) => {
          if (!current() || !results.length) return
          heardResult = true
          let finals = '', interim = ''
          // Finals are cumulative; interim hypotheses can replace previous ones.
          for (let i = finalized; i < results.length; i++) {
            const result = results[i]
            const text = result[0]?.transcript ?? ''
            if (result.isFinal) { finals += ` ${text}`; finalized = i + 1 }
            else interim += ` ${text}`
          }
          committed = matchSpeech(words, committed, finals)
          if (finals.trim() || interim.trim()) follow(matchSpeech(words, committed, interim))
          if (committed >= words.length) pause()
        }
        engine.onerror = ({ error: code }) => {
          if (!current() || code === 'no-speech') return
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            fail('Allow microphone access to use speech tracking, or choose Timed playback.')
          } else if (code === 'audio-capture') {
            fail('The microphone is unavailable. Check your input device or choose Timed playback.')
          } else if (code === 'language-not-supported') {
            fail('The selected speech language is unavailable. Choose another language or Timed playback.')
          } else fail(interrupted)
        }
        engine.onend = () => {
          if (!current()) return
          session.engine = undefined
          if (cursor.current >= words.length) { pause(); return }
          earlyEnds = !heardResult && performance.now() - startedAt < 1000 ? earlyEnds + 1 : 0
          if (earlyEnds >= 3) { fail(interrupted); return }
          // Engines can end a continuous session after silence. Keep the reading position.
          session.restart = setTimeout(listen, 250)
        }
        engine.start()
      } catch {
        fail(interrupted)
      }
    }

    listen()
  }, [available, language, pause, scriptRef, viewportRef, words])

  return { available, status, error, readWords, toggle, pause, reset }
}