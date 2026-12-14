'use client'

import { createContext, useContext } from 'react'
import type { CanvasTransport } from '@/lib/canvas/transport'

/** Only local documents. No live asset, media or assistant services belong in this subtree. */
export const IsolatedCanvasAdapter = createContext<{ api: CanvasTransport; siteId: string } | null>(null)
export const useIsolatedCanvasAdapter = () => useContext(IsolatedCanvasAdapter)