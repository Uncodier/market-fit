"use client"

import { createContext, useContext, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { SectionCardFooter } from "@/app/components/ui/section-card"

// Keep each setup form in charge of its own actions and dirty state. Route its
// buttons to this card only, alongside the agent controls, without a second bar.
const FooterTarget = createContext<HTMLDivElement | null | undefined>(undefined)

export function SupportChannelBody({ children, agent }: { children: ReactNode; agent?: ReactNode }) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  if (!agent) return <>{children}</>
  return (
    <FooterTarget.Provider value={target}>
      {children}
      <SectionCardFooter ref={setTarget} data-channel-footer="support" className="flex-wrap gap-x-3 gap-y-2 empty:hidden">
        {agent}
      </SectionCardFooter>
    </FooterTarget.Provider>
  )
}

export function SupportChannelActions({ children, className }: { children: ReactNode; className?: string }) {
  const target = useContext(FooterTarget)
  // Standalone onboarding and non-channel consumers retain their own footer.
  if (target === undefined) return <SectionCardFooter className={className}>{children}</SectionCardFooter>
  return target && createPortal(
    <div className="flex max-w-full flex-wrap items-center justify-end gap-2 [&_button]:max-w-full [&_button]:whitespace-normal">
      {children}
    </div>, target,
  )
}