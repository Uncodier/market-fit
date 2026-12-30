import type { MutableRefObject } from 'react'
import type { SelectedContextIds } from '@/app/services/context-service'
import type { HostScreenContext } from '@/app/components/screen-assistant/host-screen'
import type { ImageParameters, VideoParameters, AudioParameters, InstanceLog } from '../types'
import type { SkillSelection } from '../components/SkillSelector'

export interface UseMessageSendingProps {
  effort?: import('./use-ask-effort').AskEffort
  actor?: string
  selectedConversationId?: string
  beginCanvasTurn?: () => import('@/app/robots/canvas-chat-context').CanvasChatHost
  onCanvasReply?: (reply: import('@/app/robots/canvas-chat-context').CanvasReply) => void
  hostScreen?: HostScreenContext
  connector?: { id?: string; notice?: string }
  createCanvasInstance?: () => Promise<string | undefined>
  createConnectorInstance?: () => Promise<string | undefined>
  activeRobotInstance?: { id?: string; status?: string } | null
  selectedActivity: string
  selectedContext: SelectedContextIds
  skillSelection: SkillSelection
  messageRef: MutableRefObject<string>
  logsRef?: MutableRefObject<InstanceLog[]>
  onMessageSent?: (hasMessageBeenSent: boolean) => void
  onClearMessage?: () => void
  onScrollToBottom?: () => void
  onNewInstanceCreated?: (instanceId: string, shouldNavigate?: boolean) => void
  startInstancePolling?: (activityName: string, instanceId?: string, shouldAutoNavigate?: boolean) => Promise<void>
  onAddOptimisticMessage?: (message: string, extraDetails?: Record<string, unknown>) => void | (() => void)
  onPendingEnqueued?: () => void
  queueOccupied?: () => boolean
  imageParameters?: ImageParameters
  videoParameters?: VideoParameters
  audioParameters?: AudioParameters
}
