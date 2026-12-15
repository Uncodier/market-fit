import type { ReactNode } from 'react'

export function ComposerAppendix({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-black/5 bg-background/95 p-3 shadow-lg backdrop-blur-sm transition-all duration-500 dark:border-white/5">
      {children}
    </div>
  )
}