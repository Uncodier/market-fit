"use client"

import { IMPRENTA_NODE_W } from "@/app/lib/imprenta-card-geometry"
import { imprentaModeOptions } from "@/app/lib/imprenta-mode-layout"
import { useCanvasFeatures } from "@/app/canvas/use-canvas-features"
import { Skeleton } from "@/app/components/ui/skeleton"
import { useLayout } from "@/app/context/LayoutContext"
import { useIsMobile } from "@/app/hooks/use-mobile-view"

const resultX = IMPRENTA_NODE_W + 240

export function ImprentaSkeleton() {
  const { sidebarWidth: desktopSidebarWidth } = useLayout()
  const isMobile = useIsMobile()
  const sidebarWidth = isMobile ? 0 : desktopSidebarWidth
  /** ImprentaPanel uses width calc(100% + sidebarWidth) and negative marginLeft; flex-center is offset from the visible viewport. */
  const viewportRecenterPx = sidebarWidth / 2

  return (
    <div className="flex-1 w-full h-full relative overflow-hidden bg-background">
      {/* Background Dots Canvas Simulation */}
      <div 
        className="absolute inset-0 z-0 opacity-20"
        style={{
          backgroundImage: `radial-gradient(currentColor 2px, transparent 2px)`,
          backgroundSize: '20px 20px',
        }}
      />

      <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none overflow-hidden">
        <div style={{ transform: `translateX(${viewportRecenterPx}px)` }}>
          <div style={{ width: resultX + IMPRENTA_NODE_W }} className="relative h-[800px] scale-75 md:scale-90 lg:scale-100 origin-center">
            {/* Skeleton lines connecting nodes */}
            <svg className="absolute inset-0 w-full h-full" style={{ overflow: 'visible' }}>
              {/* From Left Top to Center */}
              <path d={`M ${IMPRENTA_NODE_W} 200 C ${IMPRENTA_NODE_W + 50} 200, ${resultX - 50} 400, ${resultX} 400`} fill="none" stroke="currentColor" strokeWidth="2" className="text-muted-foreground/20" />
              {/* From Left Bottom to Center */}
              <path d={`M ${IMPRENTA_NODE_W} 600 C ${IMPRENTA_NODE_W + 50} 600, ${resultX - 50} 400, ${resultX} 400`} fill="none" stroke="currentColor" strokeWidth="2" className="text-muted-foreground/20" />
            </svg>

            {/* Node 1 (Top Left) */}
            <div className="absolute top-[50px] left-0" style={{ width: IMPRENTA_NODE_W }}>
               <ImprentaCardSkeleton />
            </div>

            {/* Node 2 (Bottom Left) */}
            <div className="absolute top-[450px] left-0" style={{ width: IMPRENTA_NODE_W }}>
               <ImprentaCardSkeleton />
            </div>

            {/* Node 3 (Center) */}
            <div className="absolute top-[250px]" style={{ left: resultX, width: IMPRENTA_NODE_W }}>
               <ImprentaCardSkeleton result />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function ImprentaCardSkeleton({ result = false }: { result?: boolean }) {
  const modes = imprentaModeOptions(useCanvasFeatures().editor)
  return (
    <div className="w-full relative overflow-hidden bg-card/95 backdrop-blur-sm border-2 border-black/5 dark:border-white/10 rounded-3xl p-5 shadow-sm space-y-4" style={{ transform: 'translateZ(0)', backfaceVisibility: 'hidden' }}>
      {/* Floating background orbs from fancy empty card - removed per user request */}

      <div className="relative z-10 flex items-center justify-between">
         <Skeleton className="h-3 w-20 rounded uppercase" />
         {result && <Skeleton className="h-4 w-16 rounded-full" />}
      </div>
      
      {!result ? (
        <div className="relative z-10">
          <div className="flex gap-1 bg-muted/50 p-1 rounded-2xl mb-4">
             {modes.map(mode => <Skeleton key={mode.type} className="h-7 flex-1 rounded-full" />)}
          </div>

          <Skeleton className="h-[100px] w-full rounded-xl mb-4" />

          <div className="pt-3 border-t border-black/5 dark:border-white/5 flex gap-2 w-full">
             <Skeleton className="h-8 flex-1 rounded-md" />
          </div>
        </div>
      ) : (
        <div className="relative z-10">
          <Skeleton className="aspect-square w-full rounded-xl mb-4" />
          <div className="pt-3 border-t border-black/5 dark:border-white/5 flex gap-2 w-full">
             <Skeleton className="h-8 flex-1 rounded-md" />
             <Skeleton className="h-8 flex-1 rounded-md" />
             <Skeleton className="h-8 flex-1 rounded-md" />
          </div>
        </div>
      )}
    </div>
  )
}
