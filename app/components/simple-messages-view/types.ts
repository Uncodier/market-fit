import type { SpeechLanguage, SpeechVoice } from "@/lib/ai/speech-options"
import type { ReactNode } from 'react'
import type { AssistantAction } from '../screen-assistant/assistant-actions'
import type { ScreenFaq } from '../screen-assistant/faq-types'
import type { StartInstance } from '../screen-assistant/NewInstanceButton'
import type { HostScreenContext } from '@/app/components/screen-assistant/host-screen'
import type { CompactFileReceipt } from '@/app/robots/cloud-tool-deliverables'

export interface WorkspaceMessagesViewProps {
  assistantPane?: boolean
  beginCanvasTurn?: () => import('@/app/robots/canvas-chat-context').CanvasChatHost
  hostScreen?: HostScreenContext
  helpContextHint?: string
  suggestedActions?: readonly AssistantAction[]
  guide?: ScreenFaq
  startInstance?: StartInstance
  className?: string
  activeRobotInstance?: any
  selectedConversationId?: string
  isBrowserVisible?: boolean
  onMessageSent?: (hasMessageBeenSent: boolean) => void
  onHistoryChange?: (logs: readonly InstanceLog[]) => void
  onNewInstanceCreated?: (instanceId: string) => void
  hasTopHeaderSpace?: boolean // Used to add top padding for fixed headers
  conversationContext?: ReactNode
  connectorHint?: string | null
  createCanvasInstance?: () => Promise<string | undefined>
  createConnectorInstance?: () => Promise<string | undefined>
}

// Media Parameter Types
export interface ImageParameters {
  format: 'PNG' | 'JPG' | 'WebP'
  aspectRatio: '1:1' | '4:3' | '3:4' | '16:9' | '9:16' | '3:2' | '2:3'
  quality: 'standard' | 'hd'
  expectedResults?: number
}

export interface VideoParameters {
  aspectRatio: '16:9' | '9:16' | '1:1' | '3:4' | '4:3'
  resolution: '720p' | '1080p'
  duration: number // in seconds
  expectedResults?: number
}

export interface AudioParameters {
  format: 'MP3' | 'WAV'
  expectedResults?: number
  voice?: SpeechVoice
  language?: SpeechLanguage
}

export interface TextParameters {
  length?: 'short' | 'medium' | 'long'
  styles?: string[]
  expectedResults?: number
}

export interface MessageAttachment {
  id: string
  name: string
  url: string
  type: string
  size: number
  uploaded_at: string
}

export interface InstanceAsset {
  id: string
  name: string
  file_path: string
  file_type: string
  file_size: number
  site_id: string
  instance_id: string
  created_at: string
}

export interface InstanceArtifact {
  id: string
  instance_id: string
  site_id: string
  user_id: string | null
  screen: string
  url: string
  title: string | null
  description: string | null
  should_reload: boolean
  context: Record<string, unknown>
  created_at: string
}

// Define SelectedContextIds interface locally to avoid import issues
export interface SelectedContextIds {
  leads: string[]
  contents: string[]
  requirements: string[]
  tasks: string[]
  campaigns: string[]
  quotations: string[]
  deals: string[]
  records: string[]
}

export interface InstanceLog {
  id: string
  /** History holds a summary; execution payloads are read only on disclosure. */
  details_deferred?: boolean
  /** Local change token for invalidating already expanded execution data. */
  detail_revision?: number
  file_receipt?: CompactFileReceipt
  trusted_user_action?: boolean
  instance_id?: string
  site_id?: string
  log_type: 'system' | 'user_action' | 'agent_action' | 'thinking' | 'infrastructure' | 'tool_call' | 'tool_result' | 'error' | 'performance'
  level: 'debug' | 'info' | 'warn' | 'error' | 'critical'
  message: string
  /** Merged server-side; `user_feedback` is written from the robots UI for copy/feedback actions */
  details?: any
  created_at: string
  user_id?: string | null
  tool_name?: string
  tool_result?: any
  tool_args?: any
  screenshot_base64?: string
  artifacts?: unknown
  tokens_used?: number
  parent_log_id?: string | null
  // Support for alternative field names from different data sources
  toolName?: string
  tool_results?: any
  logType?: string
}

// Structured Output Types
export type EventType = 
  | 'step_completed'
  | 'step_failed' 
  | 'step_canceled'
  | 'plan_failed'
  | 'plan_new_required'
  | 'session_acquired'
  | 'session_needed'
  | 'session_saved'
  | 'user_attention_required';

export interface StructuredOutputResponse {
  event: EventType;
  step: number;
  assistant_message: string;
}

export interface StructuredOutputStyle {
  icon: string;
  color: string;
  backgroundColor: string;
  borderColor: string;
  label: string;
  priority: 'success' | 'error' | 'warning' | 'neutral' | 'info';
}

export interface InstancePlan {
  id: string
  title: string
  description?: string
  plan_type: 'objective' | 'task' | 'verification' | 'milestone'
  status: 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled' | 'blocked' | 'paused'
  instructions?: string
  expected_output?: string
  progress_percentage: number
  steps_completed: number
  steps_total: number
  priority: number
  created_at: string
  updated_at?: string
  completed_at?: string
  completion_reason?: string | null
  steps?: any // Contains the steps for the plan
  metadata?: {
    workflow_template?: boolean
    workflow_run?: boolean
    [key: string]: unknown
  }
}

export interface PlanStep {
  id: string
  title: string
  description?: string
  status: 'pending' | 'in_progress' | 'completed'
  order: number
  planId?: string // Track which plan this step belongs to
}

// Structured Output Styles Configuration (light defaults)
export const StructuredOutputStylesLight: Record<EventType, StructuredOutputStyle> = {
  // ✅ Success states
  step_completed: {
    icon: '✅',
    color: '#2e7d32',
    backgroundColor: '#e8f5e8',
    borderColor: '#4caf50',
    label: 'Step Completed',
    priority: 'success'
  },
  session_saved: {
    icon: '💾',
    color: '#1976d2',
    backgroundColor: '#e3f2fd',
    borderColor: '#2196f3',
    label: 'Session Saved',
    priority: 'success'
  },
  session_acquired: {
    icon: '🔐',
    color: '#7b1fa2',
    backgroundColor: '#f3e5f5',
    borderColor: '#9c27b0',
    label: 'Session Acquired',
    priority: 'success'
  },
  // ❌ Error states
  step_failed: {
    icon: '❌',
    color: '#d32f2f',
    backgroundColor: '#ffebee',
    borderColor: '#f44336',
    label: 'Step Failed',
    priority: 'error'
  },
  plan_failed: {
    icon: '🔴',
    color: '#d32f2f',
    backgroundColor: '#ffebee',
    borderColor: '#f44336',
    label: 'Plan Failed',
    priority: 'error'
  },
  // ⚠️ Attention states
  user_attention_required: {
    icon: '⚠️',
    color: '#f57c00',
    backgroundColor: '#fff3e0',
    borderColor: '#ff9800',
    label: 'Attention Required',
    priority: 'warning'
  },
  session_needed: {
    icon: '🔐',
    color: '#f57c00',
    backgroundColor: '#fff3e0',
    borderColor: '#ff9800',
    label: 'Session Needed',
    priority: 'warning'
  },
  // 🔄 Change states
  step_canceled: {
    icon: '⏸️',
    color: '#616161',
    backgroundColor: '#f5f5f5',
    borderColor: '#9e9e9e',
    label: 'Step Canceled',
    priority: 'neutral'
  },
  plan_new_required: {
    icon: '🔄',
    color: '#1976d2',
    backgroundColor: '#e3f2fd',
    borderColor: '#2196f3',
    label: 'New Plan Required',
    priority: 'info'
  }
};
