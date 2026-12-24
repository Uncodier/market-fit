export const recordsTableViewportClassName = "pb-0 h-[calc(100dvh-var(--topbar-height,64px))]"
export const recordsTableBodyClassName = "min-h-0 scroll-pb-[var(--workspace-dock-space,0px)] overflow-auto overscroll-y-contain"
export const recordsTableContentClassName = "flex min-h-full min-w-0 flex-none flex-col pb-[var(--workspace-dock-space,0px)]"

// Extend the scrollport behind Collections, but keep content clear of it at scroll start.
export const recordsTableUnderlayClassName = "md:-ml-[319px] md:scroll-pl-[319px] motion-safe:transition-[margin-left] motion-safe:duration-300 motion-safe:ease-in-out"
export const recordsTableInsetClassName = "md:pl-[319px] motion-safe:transition-[padding-left] motion-safe:duration-300 motion-safe:ease-in-out"
export const recordsSidebarSurfaceClassName = "bg-background supports-[backdrop-filter]:bg-background/70 supports-[backdrop-filter]:backdrop-blur-md"