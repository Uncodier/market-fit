'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { createAsset, uploadAssetFile } from '@/app/assets/actions'

export const recordingModes = { video: 'Video', audio: 'Audio', 'video-audio': 'Video + Audio' } as const
export type RecordingMode = keyof typeof recordingModes
type Session = { stream?: MediaStream; recorder?: MediaRecorder; finalizing?: boolean; stoppedAt?: number }
type CaptureOptions = { mimeTypes: readonly string[]; maxBytes: number; onCaptured: (file: File, durationMs: number) => void }
type Phase = 'idle' | 'starting' | 'recording' | 'saving'

const extensions: Record<string, string> = {
  'audio/mp4': 'm4a', 'video/mp4': 'mp4', 'audio/webm': 'webm', 'video/webm': 'webm',
  'audio/ogg': 'ogg', 'video/ogg': 'ogv', 'audio/wav': 'wav', 'audio/mpeg': 'mp3',
  'audio/aac': 'aac', 'video/quicktime': 'mov', 'video/x-matroska': 'mkv',
}

function release(session: Session) {
  const { recorder, stream } = session
  if (recorder) {
    recorder.ondataavailable = recorder.onstop = recorder.onerror = null
    if (recorder.state !== 'inactive') recorder.stop()
  }
  stream?.getTracks().forEach(track => track.stop())
  session.recorder = session.stream = undefined
}

function download(file: File) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(file)
  try {
    link.href = url
    link.download = file.name
    document.body.appendChild(link)
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

async function save(file: File, title: string, mode: RecordingMode, contentType: string, siteId: string) {
  const { path, error } = await uploadAssetFile(file)
  if (error || !path) throw new Error(error || 'Recording upload failed.')
  const result = await createAsset({
    name: file.name, description: `Recorded ${recordingModes[mode].toLowerCase()} for "${title}"`, file_path: path,
    file_type: file.type, file_size: file.size, tags: ['teleprompter-recording', mode, contentType],
    site_id: siteId,
  })
  if (result.error || !result.asset) throw new Error(result.error || 'Could not create recording asset.')
}

export function useRecording(mode: RecordingMode, title: string, contentType: string, siteId?: string, onStarted?: () => void, capture?: CaptureOptions) {
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  // Identity also guards permission requests which cannot be aborted on unmount.
  const active = useRef<Session | null>(null)

  useEffect(() => () => {
    const session = active.current
    active.current = null
    if (session) release(session)
  }, [])

  const startRecording = useCallback(async () => {
    if (active.current) return
    const session: Session = {}
    active.current = session
    setPhase('starting')

    function reset() {
      if (active.current !== session) return
      active.current = null
      release(session)
      setStream(null)
      setPhase('idle')
    }

    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Recording is unavailable. Use a supported browser on a secure connection.')
      }
      let media: MediaStream
      const audio = mode !== 'video'
      const video = mode !== 'audio'
      try {
        media = await navigator.mediaDevices.getUserMedia({
          audio,
          video: video && { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
        })
      } catch (error) {
        if (active.current !== session || !video || (error as DOMException)?.name !== 'OverconstrainedError') throw error
        media = await navigator.mediaDevices.getUserMedia({ audio, video })
      }
      session.stream = media
      if (active.current !== session) return release(session)

      const mimeType = capture?.mimeTypes.find(type => MediaRecorder.isTypeSupported(type))
      if (capture && !mimeType) throw new Error('This browser cannot record in a Canvas-compatible format.')
      const recorder = mimeType ? new MediaRecorder(media, { mimeType }) : new MediaRecorder(media)
      session.recorder = recorder
      const chunks: Blob[] = []
      let bytes = 0
      let recorderType = recorder.mimeType
      recorder.ondataavailable = ({ data }) => {
        bytes += data.size
        if (capture && bytes > capture.maxBytes) {
          toast.error('The recording exceeds 16 MiB. Try a shorter take.')
          reset()
          return
        }
        if (data.size) chunks.push(data)
        recorderType = recorder.mimeType || recorderType
      }
      const startedAt = performance.now()
      recorder.onerror = () => {
        if (active.current !== session) return
        toast.error('Recording failed. Please check your input device and try again.')
        reset()
      }
      // The last dataavailable event is delivered *after* stop() returns.
      recorder.onstop = async () => {
        if (active.current !== session) return
        session.finalizing = true
        release(session)
        setStream(null)
        try {
          if (!chunks.length) throw new Error('The recording did not contain any data.')
          const type = chunks.find(chunk => chunk.type)?.type || recorder.mimeType || recorderType || 'application/octet-stream'
          const ext = extensions[type.split(';')[0].trim().toLowerCase()] || 'bin'
          const name = `${title || mode}-recording-${Date.now()}.${ext}`
          const file = new File(chunks, name, { type })
          if (capture) {
            capture.onCaptured(file, Math.max(1, Math.round((session.stoppedAt ?? performance.now()) - startedAt)))
            return
          }
          try {
            download(file)
          } catch {
            toast.error('Could not download the recording.')
          }
          if (siteId) {
            setPhase('saving')
            await save(file, title, mode, contentType, siteId)
            if (active.current === session) toast.success('Recording saved to Assets.')
          }
        } catch (error) {
          if (active.current === session) toast.error(error instanceof Error ? error.message : 'Could not save the recording.')
        } finally {
          reset()
        }
      }
      if (capture) recorder.start(500)
      else recorder.start()
      onStarted?.()
      recorderType = recorder.mimeType || recorderType
      setStream(media)
      setPhase('recording')
    } catch (error) {
      if (active.current !== session) return
      reset()
      toast.error(error instanceof Error ? error.message : 'Could not start recording.')
    }
  }, [mode, title, contentType, siteId, onStarted, capture])

  const stopRecording = useCallback(() => {
    const session = active.current
    if (!session || session.finalizing) return
    if (session.recorder) {
      if (session.recorder.state !== 'inactive') { session.stoppedAt = performance.now(); session.recorder.stop() }
    } else {
      active.current = null
      setPhase('idle')
    }
  }, [])

  return { stream, isRecording: phase === 'recording', isSaving: phase === 'saving',
    isStarting: phase === 'starting', startRecording, stopRecording }
}