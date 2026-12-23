import { errors, isCanvasErrorCode } from './contracts/errors'

const stages = new Set(['discovery', 'read', 'inference', 'audio', 'write', 'verification'])
const reasons = new Map([
  ['captions_not_saved', 'Captions were prepared but not saved. Check transcription usage before making another request.'],
  ['not_found', 'Canvas not found.'],
  ['stale_selection', 'The selected object or revision changed. Review the current Canvas.'],
  ['clip_unavailable', 'No verified video is available for this layer.'],
  ['clip_ambiguous', 'More than one video matches. Specify the intended clip.'],
  ['clip_too_long', 'The video exceeds the two-minute transcription limit.'],
  ['clip_out_of_range', 'Check the clip trim and audio offset.'],
  ['no_audio', 'The clip has no usable audio in this interval.'],
  ['transcription_disabled', 'Transcription is disabled.'],
  ['transcription_unavailable', 'Transcription is unavailable. Check usage before making another request.'],
  ['transcription_unconfirmed', 'Transcription or its charge is unconfirmed. Check usage before making another request.'],
  ['insufficient_credits', 'There are not enough credits for this request.'],
  ['quota_exceeded', 'The request exceeds its quota.'],
  ['timing_unavailable', 'Speech timing could not be verified. Check usage or supply timed captions.'],
  ['decoder_unavailable', 'The audio decoder is unavailable.'],
  ['audio_decode_failed', 'The audio could not be decoded.'],
  ['unknown_outcome', 'Outcome unconfirmed. Check revision history and usage before sending again.'],
])

/** Never echo upstream prose, arbitrary code strings or provider details. */
export function canvasAssistantError(error: { code?: unknown; stage?: unknown } | undefined, privateTurn = false) {
  const raw = typeof error?.code === 'string' ? error.code.toLowerCase() : ''
  const stage = typeof error?.stage === 'string' && stages.has(error.stage) ? error.stage : undefined
  if (!privateTurn && !raw.startsWith('canvas_') && !stage) return
  const code = raw.replace(/^canvas_/, '')
  const reason = reasons.get(code) ?? (isCanvasErrorCode(code) ? errors[code][1] : undefined)
  const uncertain = !reason || code === 'unknown_outcome' || code === 'transcription_unconfirmed'
  const label = `Canvas${stage ? ` ${stage}` : ''}`
  return { message: reason ? `${label} (${code}): ${reason}` : `${label}: Outcome unconfirmed. Check the original turn.`,
    code: uncertain ? 'CANVAS_UNCONFIRMED' : 'CANVAS_FAILED' }
}