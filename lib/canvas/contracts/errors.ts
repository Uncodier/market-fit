// Public failure vocabulary. Never display Postgres/provider text or arbitrary response bodies.
export const errors = {
  invalid_input: [400, 'Invalid Canvas request.'],
  unauthorized: [401, 'Sign in to access Canvas.'],
  forbidden: [403, 'Canvas access denied.'],
  not_found: [404, 'Canvas resource unavailable.'],
  version_conflict: [409, 'The Canvas has changed. Compare with the latest version before saving.'],
  patch_conflict: [409, 'The patch does not match exactly once. Read the source before editing again.'],
  operation_mismatch: [409, 'This operation ID belongs to a different command.'],
  archived: [409, 'Unarchive the Canvas before editing.'],
  payload_too_large: [413, 'Canvas request exceeds the size limit.'],
  unsupported_media_type: [415, 'Canvas commands require JSON.'],
  quota_exceeded: [422, 'Canvas storage quota exceeded.'],
  invalid_binding: [422, 'Cannot bind this source. Check marked layers for ambiguous HTML, unsupported markers, duplicate IDs or invalid clip timing.'],
  asset_unavailable: [422, 'A referenced asset is unavailable.'],
  unavailable: [503, 'Canvas is temporarily unavailable.'],
  unknown_outcome: [503, 'Save outcome is unknown. Check this operation before issuing another command.'],
} as const

export type CanvasErrorCode = keyof typeof errors
export function isCanvasErrorCode(code: unknown): code is CanvasErrorCode {
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(errors, code)
}