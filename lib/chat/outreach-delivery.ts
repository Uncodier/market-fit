type Metadata = Record<string, unknown> | null | undefined

/** Never release a dispatch claim through moderation, even while verification is in progress. */
export function outreachDeliveryLabel(metadata: Metadata) {
  if (metadata?.status === 'unverified') return 'chat.status.unverified'
  const marker = metadata?.outreach_delivery as { state?: unknown } | null | undefined
  if (marker?.state !== 'dispatching') return undefined
  return metadata?.status === 'accepted' && metadata.outreach_deferred_reason === 'delivery_uncertain'
    ? 'chat.status.unverified' : 'chat.status.sending'
}
