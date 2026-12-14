import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { Sparkles } from "./icons"

interface EmptyStateProps {
  icon?: ReactNode
  title: string
  description: string
  features?: { title: string; items: string[] }[]
  hint?: string
  action?: ReactNode
  className?: string
  variant?: "simple" | "fancy"
}

export function EmptyState({
  icon = <Sparkles />,
  title,
  description,
  features,
  hint,
  action,
  className,
  variant = "fancy",
}: EmptyStateProps) {
  const isSimple = variant === "simple"

  return (
    <div data-empty-state={variant} className={cn("flex min-h-64 items-center justify-center py-8", className)}>
      <div data-empty-content className={cn("min-w-0 px-4 text-center", isSimple ? "max-w-md" : "max-w-2xl")}>
        {icon && <div aria-hidden="true" className={cn(
          "mx-auto mb-6 flex items-center justify-center text-primary [&_svg]:!stroke-current [&_svg_*]:!fill-none",
          isSimple ? "size-24 [&>*]:!size-24" : "size-24 rounded-2xl border border-primary/20 bg-primary/10 shadow-lg sm:size-32 [&>*]:!size-12",
        )}>{icon}</div>}
        {isSimple
          ? <h3 className="text-xl font-semibold text-foreground">{title}</h3>
          : <h2 className="text-2xl font-bold text-foreground">{title}</h2>}
        {description && <p className={cn("mx-auto mt-3 leading-relaxed text-muted-foreground", isSimple ? "max-w-sm text-sm" : "max-w-lg text-base")}>{description}</p>}
        {!isSimple && !!features?.length && (
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            {features.map(({ title: featureTitle, items }) => (
              <div key={featureTitle} className="w-full max-w-xs rounded-xl border bg-muted/30 p-5 shadow-sm">
                <h3 className="mb-3 font-semibold text-foreground">{featureTitle}</h3>
                <ul className="list-disc space-y-2 ps-4 text-start text-sm text-muted-foreground">
                  {items.map(item => <li key={item}>{item}</li>)}
                </ul>
              </div>
            ))}
          </div>
        )}
        {!isSimple && hint && <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed text-muted-foreground">{hint}</p>}
        {action && <div className="mt-6">{action}</div>}
      </div>
    </div>
  )
}

export function IsEmpty({ variant = "simple", ...props }: Pick<EmptyStateProps, "title" | "description" | "icon" | "action" | "className" | "variant">) {
  return <EmptyState {...props} variant={variant} />
}