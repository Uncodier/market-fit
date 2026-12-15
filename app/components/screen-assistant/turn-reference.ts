import { z } from 'zod'
import { expectedProof, screenProofSchema, screenRefSchema } from '@/lib/canvas/screen-outcome'
import type { ScreenEnvelope } from './contract'

// What this tab expects the server to prove. Neither the proof nor the request
// reference is a grant. Only the four reference fields go to the status route.
export const locatorSchema = z.object({
  ref: screenRefSchema.strict(), proof: screenProofSchema, readOnly: z.boolean(),
}).strict().refine(({ ref, proof, readOnly }) =>
  (proof.screen_key === 'contentCreator') === !!ref.instance_node_id &&
  (!ref.instance_node_id || !!ref.instance_id) && (proof.resource.kind !== 'asset' || readOnly) &&
  (proof.resource.kind !== 'collection' || proof.resource.id === ref.site_id))

export type TurnLocator = z.infer<typeof locatorSchema>

export function turnLocator(input: ScreenEnvelope): TurnLocator {
  const { site_id, request_id, instance_id, instance_node_id } = input
  return locatorSchema.parse({ ref: { site_id, request_id, instance_id, instance_node_id },
    proof: expectedProof(site_id, input.screen_context), readOnly: !!input.screen_read_only })
}