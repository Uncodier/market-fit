import { createContext } from 'react'

export const WorkspaceAssistantContext = createContext<{
  openGeneral: () => void
  closeGeneral: () => void
} | null>(null)