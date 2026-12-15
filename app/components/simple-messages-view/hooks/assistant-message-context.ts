import type { HostScreenContext } from '@/app/components/screen-assistant/host-screen'
import { contextService, type SelectedContextIds } from '@/app/services/context-service'
import type { AudioParameters, ImageParameters, VideoParameters } from '../types'

// The embed resolves the canonical descriptor. Copy only its public fields, not the host object.
export function snapshotAskHost(activity: string, screen?: HostScreenContext, connectorSelected = false) {
  return activity === 'ask' && !connectorSelected && screen ? { key: screen.key, title: screen.title } : undefined
}

export type MessageContextOptions = {
  siteId: string
  selectedContext: SelectedContextIds
  hostScreen?: HostScreenContext
  imageParameters?: ImageParameters
  videoParameters?: VideoParameters
  audioParameters?: AudioParameters
}

/** Live submissions serialize this context; the queue stores the same fields as JSON. */
export async function prepareAssistantContext(activity: string, params: MessageContextOptions, connector?: string) {
  const host = snapshotAskHost(activity, params.hostScreen, !!connector)
  const data = await contextService.getContextData(params.selectedContext, params.siteId)
  const mediaType = activity === 'generate-image' ? 'image' : activity === 'generate-video' ? 'video'
    : activity === 'generate-audio' ? 'audio' : 'text'
  const media = mediaType === 'image' ? params.imageParameters : mediaType === 'video' ? params.videoParameters
    : mediaType === 'audio' ? params.audioParameters : undefined
  const { expectedResults, ...parameters } = media ?? {}
  const context: Record<string, unknown> = {
    ...(data && typeof data === 'object' && !Array.isArray(data) ? data : data ? { raw_context: data } : {}),
    mediaType, output_type: mediaType, parameters, selected_context: params.selectedContext,
  }
  if (host) context.host_screen = host
  else delete context.host_screen
  return { context, expectedResults: expectedResults || 1, records: data?.records }
}