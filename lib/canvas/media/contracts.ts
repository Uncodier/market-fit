import {z} from 'zod'
export const mediaLayer=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
export const mediaCursor=z.string().regex(/^[0-9]{1,7}:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
const ms=z.number().int().min(0).max(7200000)
const time={id:z.string().uuid(),source_from_ms:ms,source_to_ms:ms,timeline_from_ms:ms,timeline_to_ms:ms}
const window={window_from_ms:ms,window_to_ms:ms}
export const referencePage=z.object({status:z.enum(['queued','processing','ready','partial','blocked','failed']),
  reason:z.enum(['unknown_outcome','policy_disabled','daily_limit','route_changed','billing_unavailable','provider_unavailable','source_unavailable','admission_unavailable','frames_failed','no_speech','no_audio']).nullable(),
  audio:z.enum(['no_audio','present','unknown']),coverage:z.array(z.object({from_ms:ms,to_ms:ms})).max(32),next_cursor:mediaCursor.nullable(),
  items:z.array(z.discriminatedUnion('kind',[
    z.object({...time,...window,kind:z.literal('transcript'),text:z.string().max(1500)}),z.object({...time,...window,kind:z.literal('topic'),text:z.string().max(800)}),
    z.object({...time,kind:z.literal('frame'),width:z.number().int().min(1).max(768),height:z.number().int().min(1).max(768)}),
  ])).max(24)})
export type ReferencePage=z.infer<typeof referencePage>