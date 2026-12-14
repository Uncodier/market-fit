"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/app/components/ui/button"
import { InlineOptionSelector, type InlineOption } from "@/app/components/ui/inline-option-selector"
import { Badge } from "@/app/components/ui/badge"
import { RotateCcw, Settings, PlayCircle, StopCircle, ChevronLeft, Eye, EyeOff, Pencil, Play, Pause, Video, Speaker, Movie } from "@/app/components/ui/icons"
import { cn } from "@/lib/utils"
import { usePlayback } from "./use-playback"
import { recordingModes, useRecording, type RecordingMode } from "./use-recording"
import { defaultSettings, SettingsPanel } from "./SettingsPanel"
import { CameraPreview } from "./CameraPreview"
import { ScriptViewport } from "./ScriptViewport"
import { ScriptEditor } from "./ScriptEditor"
import type { PlaybackMode } from "./PlaybackSettings"
import { speechWords } from "./speech-matching"
import { useSpeechPlayback } from "./use-speech-playback"

const iconButtonClass = "h-12 w-12 md:h-8 md:w-8 bg-black/50 text-white ring-1 ring-white/25 hover:bg-black/70"

const recordingOptions: readonly InlineOption<RecordingMode>[] = [
  { value: 'video', label: recordingModes.video, icon: Video },
  { value: 'audio', label: recordingModes.audio, icon: Speaker },
  { value: 'video-audio', label: recordingModes['video-audio'], icon: Movie },
]

interface ReaderProps {
  initialText?: string
  title?: string
  contentType?: string
  siteId?: string
  contentId?: string
  onSave?: (text: string) => Promise<void>
}

export function Reader({ initialText = "", title = "Teleprompter", contentType = "script", siteId, contentId, onSave }: ReaderProps) {
  const router = useRouter()
  const [settings, setSettings] = useState(defaultSettings)
  const [showControls, setShowControls] = useState(true)
  const [showSettings, setShowSettings] = useState(false)
  const [mode, setMode] = useState<RecordingMode>(contentType === "podcast" ? "audio" : "video-audio")
  const [playbackMode, setPlaybackMode] = useState<PlaybackMode>('timed')
  const [language, setLanguage] = useState('')
  const controlsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scriptRef = useRef<HTMLDivElement>(null)
  const [plainText, setText] = useState(initialText)
  const [editing, setEditing] = useState(!initialText.trim())
  const wordCount = useMemo(() => plainText.match(/\S+/g)?.length ?? 0, [plainText])
  const backHref = contentId ? `/content/${contentId}` : "/navigation"
  const timed = playbackMode === 'timed'
  const speechScript = useMemo(() => timed ? [] : speechWords(plainText), [plainText, timed])
  const { scrollContainerRef, startScrolling, pauseScrolling, toggleScrolling, resetScroll, isScrolling, elapsedTime, totalSeconds } = usePlayback(wordCount, settings.scrollSpeed, timed)
  const { status: speechStatus, available: speechAvailable, error: speechError, readWords, toggle: toggleSpeech, pause: pauseSpeech, reset: resetSpeech } = useSpeechPlayback(speechScript, language, scrollContainerRef, scriptRef)
  // Preserve the timed recording workflow. Voice recognition always requires its own action.
  const { stream, isRecording, isSaving, isStarting, startRecording, stopRecording } = useRecording(mode, title, contentType, siteId, timed ? startScrolling : undefined)
  const recordingBusy = isRecording || isSaving || isStarting
  const togglePlayback = timed ? toggleScrolling : toggleSpeech
  const resetPlayback = useCallback(() => {
    resetSpeech()
    resetScroll()
  }, [resetScroll, resetSpeech])
  const goBack = useCallback(() => {
    pauseSpeech()
    router.push(backHref)
  }, [backHref, pauseSpeech, router])

  function changePlaybackMode(next: PlaybackMode) {
    if (next === playbackMode || (next === 'speech' && !speechAvailable)) return
    pauseScrolling()
    resetSpeech()
    setPlaybackMode(next)
  }

  const backLabel = contentId ? "Back to Editor" : "Back to Apps"
  const listening = speechStatus !== 'idle'
  const playing = timed ? isScrolling : listening
  const playbackLabel = timed ? (playing ? 'Pause' : 'Play') : (listening ? 'Pause listening' : 'Start listening')
  const canPlay = timed ? wordCount > 0 : speechAvailable && speechScript.length > 0
  const progress = timed ? elapsedTime : readWords
  const progressTotal = timed ? totalSeconds : speechScript.length
  const progressUnit = timed ? 'seconds' : 'words'
  const recordLabel = isSaving ? "Saving..." : isStarting ? "Starting..." : isRecording ? "Stop" : `Record ${recordingModes[mode].toLowerCase()}`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60

  useEffect(() => {
    // Hide controls after 3 seconds of inactivity
    const resetControlsTimeout = () => {
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current)
      }
      controlsTimeoutRef.current = setTimeout(() => {
        setShowControls(false)
      }, 3000)
    }

    const handleMouseMove = () => {
      setShowControls(true)
      resetControlsTimeout()
    }

    const handleKeyPress = (e: KeyboardEvent) => {
      if (editing || e.defaultPrevented) return
      if (e.target instanceof HTMLElement && e.target.closest('input, select, button, [role=slider]') && e.code === 'Space') return
      if (e.code === 'Space') {
        e.preventDefault()
        if (canPlay) togglePlayback()
      } else if (e.code === 'Escape') {
        goBack()
      } else if (e.code === 'ArrowUp' && (e.ctrlKey || e.metaKey)) {
        // Ctrl/Cmd + Up: Increase font size
        e.preventDefault()
        setSettings(prev => ({ ...prev, fontSize: Math.min(72, prev.fontSize + 2) }))
      } else if (e.code === 'ArrowDown' && (e.ctrlKey || e.metaKey)) {
        // Ctrl/Cmd + Down: Decrease font size
        e.preventDefault()
        setSettings(prev => ({ ...prev, fontSize: Math.max(12, prev.fontSize - 2) }))
      } else if (timed && e.code === 'ArrowRight' && (e.ctrlKey || e.metaKey)) {
        // Ctrl/Cmd + Right: Increase speed
        e.preventDefault()
        setSettings(prev => ({ ...prev, scrollSpeed: Math.min(300, prev.scrollSpeed + 5) }))
      } else if (timed && e.code === 'ArrowLeft' && (e.ctrlKey || e.metaKey)) {
        // Ctrl/Cmd + Left: Decrease speed
        e.preventDefault()
        setSettings(prev => ({ ...prev, scrollSpeed: Math.max(5, prev.scrollSpeed - 5) }))
      } else if (e.code === 'KeyR' && (e.ctrlKey || e.metaKey)) {
        // Ctrl/Cmd + R: Reset to beginning
        e.preventDefault()
        resetPlayback()
      }
    }

    window.addEventListener('pointermove', handleMouseMove)
    window.addEventListener('pointerdown', handleMouseMove)
    window.addEventListener('keydown', handleKeyPress)

    // Initial timeout
    resetControlsTimeout()

    return () => {
      window.removeEventListener('pointermove', handleMouseMove)
      window.removeEventListener('pointerdown', handleMouseMove)
      window.removeEventListener('keydown', handleKeyPress)
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current)
      }
    }
  }, [canPlay, editing, goBack, resetPlayback, timed, togglePlayback])

  return (
    <div
      className="fixed inset-0 overflow-hidden"
      style={{ backgroundColor: settings.backgroundColor }}
    >
      {stream && stream.getVideoTracks().length > 0 && <CameraPreview stream={stream} />}
      <ScriptViewport scrollContainerRef={scrollContainerRef} scriptRef={scriptRef} settings={settings} text={plainText} />
      {progressTotal > 0 && (
        <div role="progressbar" aria-label={timed ? 'Reading time' : 'Script progress'} aria-valuemin={0} aria-valuemax={progressTotal}
          aria-valuenow={progress} aria-valuetext={`${progress} of ${progressTotal} ${progressUnit}`}
          className="pointer-events-none absolute left-0.5 top-1/2 h-0.5 -translate-y-1/2 overflow-hidden rounded-full"
          style={{ width: Math.min(32, settings.padding - 4), color: settings.textColor }}>
          <span aria-hidden="true" className="absolute inset-0 bg-current opacity-30" />
          <span aria-hidden="true" className="absolute inset-0 origin-left bg-current"
            style={{ transform: `scaleX(${progress / progressTotal})` }} />
        </div>
      )}

      {editing && <ScriptEditor initialText={plainText} savedText={initialText} onSave={onSave}
        onClose={() => { setEditing(false); setShowControls(true) }}
        onApply={text => {
          resetPlayback()
          setText(text)
          setEditing(false)
          setShowControls(true)
        }} />}

      {/* Controls overlay */}
      <div
        className={cn(
          "fixed inset-0 pointer-events-none transition-opacity duration-300 has-[[data-expanded=true]]:opacity-100",
          (showControls || showSettings) ? "opacity-100" : "opacity-0"
        )}
      >
        {/* Top controls */}
        <div className="absolute top-4 left-4 right-4 flex items-center justify-between pointer-events-auto">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="secondary"
              size="icon" aria-label={backLabel} title={backLabel}
              onClick={goBack}
              className={iconButtonClass}
            >
              <ChevronLeft size={16} />
            </Button>

            <Badge className="min-w-0 truncate bg-black/50 text-white border-white/20">
              {title}
            </Badge>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" disabled={recordingBusy}
              onClick={() => {
                pauseScrolling()
                pauseSpeech()
                setEditing(true)
              }} className="h-12 shrink-0 gap-2 bg-black/50 text-white ring-1 ring-white/25 hover:bg-black/70 md:h-8">
              <Pencil size={16} /><span>Edit script</span>
            </Button>
            <Button
              variant="secondary"
              size="icon"
              aria-label="Teleprompter settings"
              onClick={() => setShowSettings(!showSettings)}
              className={iconButtonClass}
            >
              <Settings className="h-4 w-4" />
            </Button>

            <Button
              variant="secondary"
              size="icon"
              aria-label="Toggle controls"
              onClick={() => { setShowSettings(false); setShowControls(!showControls) }}
              className={iconButtonClass}
            >
              {(showControls || showSettings) ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        {/* Bottom controls */}
        <div className="absolute bottom-4 left-1/2 w-max max-w-[96vw] transform -translate-x-1/2 pointer-events-auto">
          <div className="flex flex-wrap justify-center items-center gap-2 bg-black/50 backdrop-blur-sm rounded-lg p-4 border border-white/20">
            {/* Quick font size controls */}
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="icon"
                aria-label="Decrease font size"
                onClick={() => setSettings(prev => ({ ...prev, fontSize: Math.max(12, prev.fontSize - 4) }))}
                className={iconButtonClass}
              >
                A-
              </Button>
              <span className="text-white text-xs min-w-[30px] text-center">{settings.fontSize}</span>
              <Button
                variant="secondary"
                size="icon"
                aria-label="Increase font size"
                onClick={() => setSettings(prev => ({ ...prev, fontSize: Math.min(72, prev.fontSize + 4) }))}
                className={iconButtonClass}
              >
                A+
              </Button>
            </div>

            <div className="w-px h-6 bg-white/20" />

            {timed ? <>
              {/* Quick speed controls */}
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="icon" aria-label="Decrease scroll speed" className={iconButtonClass}
                  onClick={() => setSettings(prev => ({ ...prev, scrollSpeed: Math.max(5, prev.scrollSpeed - 5) }))}>
                  🐌
                </Button>
                <span className="text-white text-xs min-w-[35px] text-center">{settings.scrollSpeed}%</span>
                <Button variant="secondary" size="icon" aria-label="Increase scroll speed" className={iconButtonClass}
                  onClick={() => setSettings(prev => ({ ...prev, scrollSpeed: Math.min(300, prev.scrollSpeed + 5) }))}>
                  🐰
                </Button>
              </div>

              <div className="w-px h-6 bg-white/20" />

              {/* Timer display */}
              <div className="rounded bg-white/10 px-3 py-1 text-center text-sm text-white">
                <div className="text-xs text-white/60">Elapsed</div>
                <div className="font-mono">
                  {Math.floor(elapsedTime / 60).toString().padStart(2, '0')}:
                  {(elapsedTime % 60).toString().padStart(2, '0')}
                </div>
              </div>
              <div className="rounded bg-white/10 px-3 py-1 text-center text-sm text-white">
                <div className="text-xs text-white/60">Est. Total</div>
                <div className="font-mono">
                  {minutes.toString().padStart(2, '0')}:
                  {seconds.toString().padStart(2, '0')}
                </div>
              </div>
            </> : <div className="rounded bg-white/10 px-3 py-1 text-center text-sm text-white">
              <div className="text-xs text-white/70">Speech Tracking</div>
              <div className="font-mono">{readWords} / {speechScript.length} words</div>
            </div>}

            <div className="w-px h-6 bg-white/20" />

            <Button
              variant="secondary"
              size="icon"
              aria-label="Restart from beginning"
              onClick={resetPlayback}
              className={iconButtonClass}
            >
              <RotateCcw className="h-4 w-4" />
            </Button>

            <Button
              variant="default"
              tint={playing ? "destructive" : "whatsapp"}
              size="lg"
              disabled={!canPlay}
              onClick={togglePlayback}
              className="gap-2 px-6"
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
              <span>{playbackLabel}</span>
            </Button>

            <InlineOptionSelector kind="recording" appearance="black" label="Recording mode" options={recordingOptions}
              value={mode} onChange={setMode} disabled={recordingBusy} />
            <Button
              variant={isRecording ? "destructive" : "secondary"}
              size="icon" aria-label={recordLabel} title={recordLabel}
              onClick={isRecording ? stopRecording : startRecording}
              disabled={isSaving || isStarting}
              className={cn(
                "h-12 w-12 md:h-8 md:w-8",
                isRecording
                  ? "bg-red-600 hover:bg-red-700 text-white ring-1 ring-white/25"
                  : "bg-black/50 text-white ring-1 ring-white/25 hover:bg-black/70",
                isSaving && "opacity-75"
              )}
            >
              {isSaving || isStarting ? (
                <span className="h-4 w-4 animate-pulse rounded-full bg-white/30" />
              ) : isRecording ? (
                <StopCircle size={16} />
              ) : (
                <PlayCircle size={16} />
              )}
            </Button>
          </div>
        </div>

        {showSettings && <SettingsPanel {...{settings, setSettings, minutes, seconds, wordCount}}
          playback={{ mode: playbackMode, onModeChange: changePlaybackMode, language, speechAvailable, modeDisabled: isStarting,
            onLanguageChange: next => { pauseSpeech(); setLanguage(next) } }}
          onClose={() => setShowSettings(false)} />}
      </div>

      {!timed && <div className="pointer-events-none absolute inset-x-4 top-[4.5rem] flex flex-col items-center text-center text-sm text-white">
        <div role="status">
          {listening && <div className="rounded-full bg-black/80 px-3 py-1 ring-1 ring-white/25">
            {speechStatus === 'starting' ? 'Starting microphone…' : 'Listening…'}
          </div>}
        </div>
        {speechError && <p role="alert" className="max-w-md rounded-lg bg-black/90 px-3 py-2 ring-1 ring-white/25">{speechError}</p>}
      </div>}

      {/* Keyboard shortcuts hint */}
      <div className={cn(
        "hidden 2xl:block fixed bottom-4 left-4 text-xs text-white/60 pointer-events-none transition-opacity duration-300",
        (showControls || showSettings) ? "opacity-100" : "opacity-0"
      )}>
        <div className="space-y-1">
          <div>Press SPACE to {timed ? 'play/pause' : 'start/pause listening'} • ESC to go back</div>
          <div>Ctrl+↑/↓ font size{timed && ' • Ctrl+←/→ speed'} • Ctrl+R reset</div>
        </div>
      </div>

    </div>
  )
}
