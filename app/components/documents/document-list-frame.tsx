import type React from "react"
import { cn } from "@/lib/utils"
import { TableHead } from "@/app/components/ui/table"

export function documentListShellClassName(className?: string) {
  return cn(
    "overflow-hidden rounded-xl border border-border/70 bg-card",
    className
  )
}

export function DocumentListHead({
  children,
  className,
  align = "left",
}: {
  children?: React.ReactNode
  className?: string
  align?: "left" | "right"
}) {
  return (
    <TableHead
      className={cn(
        "h-10 px-4 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground/80",
        align === "right" && "text-right",
        className
      )}
    >
      {children}
    </TableHead>
  )
}
