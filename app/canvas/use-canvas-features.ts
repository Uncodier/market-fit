"use client"

import { useOptionalScreenAccess } from '@/app/context/ScreenAccessContext'
import type { CanvasFeatureFlags } from '@/lib/permissions/workspace-screen-scope'

export interface CanvasFeatures extends CanvasFeatureFlags {
  screen_assistant: boolean
  loading: boolean
  unavailable: boolean
  retry: () => void
}

const unavailable: CanvasFeatures = { editor: false, assistant: false, media: false, screen_assistant: false, loading: false, unavailable: true, retry: () => {} }

export function useCanvasFeatures(): CanvasFeatures {
  return useOptionalScreenAccess()?.canvasFeatures ?? unavailable
}