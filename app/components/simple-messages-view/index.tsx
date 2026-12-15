'use client'

// The native view and the scoped sources do not import the workspace controller:
// opening a Canvas must not initialize ordinary Robots history or services.
export { SimpleMessagesView } from './conversation'
export { BoundRobotsConversation } from './embedded'
export { PreviewRobotsConversation } from './preview'