'use client'

import { useSyncExternalStore } from 'react'

const media = '(max-width: 767px)'
function subscribe(refresh: () => void) {
  const viewport = window.matchMedia(media)
  viewport.addEventListener('change', refresh)
  return () => viewport.removeEventListener('change', refresh)
}

// An unknown viewport must not start desktop controls or board-only reads.
export function useCampaignMobile(): boolean | null {
  return useSyncExternalStore<boolean | null>(subscribe, () => window.matchMedia(media).matches, () => null)
}