import type { CanvasEditorSelection } from '@/app/components/canvas/CanvasEditor'
import type { CanvasReceipt } from '@/lib/canvas/contracts'
import type { ReactNode } from 'react'

/** The optional private conversation pane and the graph's Run button share the same
 * object proof and node barrier. The graph owns the editor and remains mounted. */
export interface ImprentaCanvasAssistantHost {
  /** Render children in the same location even when the pane is disabled or compact. */
  children: ReactNode
  enabled: boolean
  detail: 'compact'|'full'
  actorId: string
  siteId: string
  instanceId: string
  instanceNodeId: string
  canvasId: string
  readOnly: boolean
  selection: CanvasEditorSelection | null
  freezeBeforeSend(): Promise<CanvasEditorSelection>
  onReceipt(receipt: CanvasReceipt, expectedBaseVersion?: number): void
}
export type ImprentaCanvasAssistantSlot = (host: ImprentaCanvasAssistantHost) => ReactNode