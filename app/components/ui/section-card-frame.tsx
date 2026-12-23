import * as React from "react"
import { cn } from "@/lib/utils"

export function sectionCardShellClassName(className?: string) {
  return cn(
    "overflow-hidden rounded-xl border border-border/70 bg-card text-card-foreground",
    className
  )
}

const SectionCard = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={sectionCardShellClassName(className)}
    {...props}
  />
))
SectionCard.displayName = "SectionCard"

interface SectionCardHeaderProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  title?: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
}

const SectionCardHeader = React.forwardRef<HTMLDivElement, SectionCardHeaderProps>(
  ({ className, title, description, actions, children, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "px-5 py-4",
        children ? "flex flex-col gap-1" : "flex items-start justify-between gap-3",
        className
      )}
      {...props}
    >
      {children ?? (
        <>
          <div className="min-w-0 space-y-1">
            {title ? (
              <h3 className="text-lg font-semibold tracking-tight text-foreground">
                {title}
              </h3>
            ) : null}
            {description ? (
              <p className="text-sm text-muted-foreground">{description}</p>
            ) : null}
          </div>
          {actions ? <div className="shrink-0">{actions}</div> : null}
        </>
      )}
    </div>
  )
)
SectionCardHeader.displayName = "SectionCardHeader"

const SectionCardTitle = React.forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h3
    ref={ref}
    className={cn("text-lg font-semibold tracking-tight text-foreground", className)}
    {...props}
  />
))
SectionCardTitle.displayName = "SectionCardTitle"

const SectionCardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} />
))
SectionCardDescription.displayName = "SectionCardDescription"

const SectionCardContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("space-y-4 px-5 pb-5 pt-0", className)} {...props} />
))
SectionCardContent.displayName = "SectionCardContent"

export const SectionCardFrameFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => <div ref={ref} className={cn(
    "flex items-center justify-end gap-2 border-t border-border/70 bg-muted/30 px-5 py-3", className,
  )} {...props} />
)
SectionCardFrameFooter.displayName = "SectionCardFrameFooter"

export { SectionCard, SectionCardHeader, SectionCardTitle, SectionCardDescription, SectionCardContent }
export type { SectionCardHeaderProps }
