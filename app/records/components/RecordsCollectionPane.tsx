import { useLayoutEffect, useRef, type ReactNode, type Ref } from "react"
import { cn } from "@/lib/utils"
import { recordsTableBodyClassName, recordsTableContentClassName, recordsTableInsetClassName, recordsTableUnderlayClassName } from "./records-table-layout"

// The shell reserves the top bar outside this pane. Extend only the scroller
// behind both bars and put the same clearance INSIDE its scrolling content.
const chromeHeight = "[--records-chrome:calc(var(--topbar-height,64px)+var(--records-toolbar-height,var(--workspace-header-height,64px)))]"

interface Props {
  table: boolean
  sidebarOpen: boolean
  artifact: boolean
  label: string
  scrollRef: Ref<HTMLDivElement>
  toolbar: ReactNode
  children: ReactNode
}

export function RecordsCollectionPane({ table, sidebarOpen, artifact, label, scrollRef, toolbar, children }: Props) {
  const pane = useRef<HTMLDivElement>(null)
  const header = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const host = pane.current, bar = header.current
    if (!table || artifact || !host || !bar) return
    // Filters can wrap when Collections or Help narrows the pane. Reserve the
    // real toolbar height, without storing scroll/resize state in React.
    const measure = () => host.style.setProperty("--records-toolbar-height", `${bar.getBoundingClientRect().height}px`)
    measure()
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : undefined
    observer?.observe(bar)
    return () => { observer?.disconnect(); host.style.removeProperty("--records-toolbar-height") }
  }, [table, artifact])

  return <div ref={pane} className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col transition-[margin] duration-300 ease-in-out",
    sidebarOpen && "md:ml-[319px]", table && !artifact && chromeHeight)}>
    {table ? !artifact && <div ref={header} className="relative z-[150] shrink-0">{toolbar}</div> : toolbar}
    <div ref={scrollRef} data-records-scrollport={table ? "" : undefined}
      role={table ? "region" : undefined} aria-label={table ? label : undefined} tabIndex={table ? 0 : undefined}
      className={cn("flex min-w-0 flex-1 flex-col", table && recordsTableBodyClassName,
        table && "relative isolate mt-[calc(0px-var(--records-chrome,0px))] scroll-pt-[var(--records-chrome,0px)]",
        table && sidebarOpen && recordsTableUnderlayClassName)}>
      <div className={cn(table ? recordsTableContentClassName : "flex min-w-0 flex-1 flex-col",
        table && "pt-[var(--records-chrome,0px)]", table && sidebarOpen && recordsTableInsetClassName)}>
        {children}
      </div>
    </div>
  </div>
}