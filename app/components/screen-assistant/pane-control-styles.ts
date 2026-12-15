// Match StickyHeader's vertical center without reserving space in the conversation.
export const paneControlClassName = 'absolute top-[calc((var(--workspace-header-height,64px)-2rem)/2)] z-30 !h-8 !w-8 rounded-full bg-[var(--assistant-control-bg,hsl(var(--background)/0.9))] text-muted-foreground hover:text-foreground'

// In Canvas both chats fill the pane. Inset just the transcript/composer, not
// its sibling NewInstanceButton: that button belongs on the same row as Close.
export const canvasConversationClassName = 'absolute inset-x-0 bottom-0 top-[var(--workspace-header-height,64px)] h-auto'
export const canvasControlTheme = '[--assistant-control-bg:transparent]'