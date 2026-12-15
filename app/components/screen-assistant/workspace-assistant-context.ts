import { createContext } from 'react'

export const WorkspaceAssistantContext = createContext<{
  openGeneral: () => void
  closeGeneral: () => void
  editorHelpRequested?: boolean
} | null>(null)