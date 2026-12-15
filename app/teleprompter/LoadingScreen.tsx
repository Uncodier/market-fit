export function LoadingScreen() {
    return (
      <div
        className="fixed inset-0 overflow-hidden bg-black"
      >
        {/* Skeleton for top controls */}
        <div className="absolute top-4 left-4 right-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="h-8 w-24 bg-white/10 animate-pulse rounded"></div>
            <div className="h-6 w-32 bg-white/10 animate-pulse rounded"></div>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 bg-white/10 animate-pulse rounded"></div>
            <div className="h-8 w-8 bg-white/10 animate-pulse rounded"></div>
          </div>
        </div>

        {/* Skeleton for main text content */}
        <div className="h-full flex items-center justify-center p-20">
          <div className="max-w-4xl w-full space-y-8">
            <div className="space-y-6">
              <div className="h-8 bg-white/10 animate-pulse rounded w-3/4 mx-auto"></div>
              <div className="h-8 bg-white/10 animate-pulse rounded w-full mx-auto"></div>
              <div className="h-8 bg-white/10 animate-pulse rounded w-5/6 mx-auto"></div>
            </div>

            <div className="space-y-6">
              <div className="h-8 bg-white/10 animate-pulse rounded w-4/5 mx-auto"></div>
              <div className="h-8 bg-white/10 animate-pulse rounded w-full mx-auto"></div>
              <div className="h-8 bg-white/10 animate-pulse rounded w-2/3 mx-auto"></div>
            </div>

            <div className="space-y-6">
              <div className="h-8 bg-white/10 animate-pulse rounded w-5/6 mx-auto"></div>
              <div className="h-8 bg-white/10 animate-pulse rounded w-3/4 mx-auto"></div>
              <div className="h-8 bg-white/10 animate-pulse rounded w-4/5 mx-auto"></div>
            </div>
          </div>
        </div>

        {/* Skeleton for bottom controls */}
        <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2">
          <div className="flex items-center gap-4 bg-white/10 backdrop-blur-sm rounded-lg p-4">
            {/* Font controls skeleton */}
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 bg-white/20 animate-pulse rounded"></div>
              <div className="h-4 w-6 bg-white/20 animate-pulse rounded"></div>
              <div className="h-8 w-8 bg-white/20 animate-pulse rounded"></div>
            </div>

            <div className="w-px h-6 bg-white/20" />

            {/* Speed controls skeleton */}
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 bg-white/20 animate-pulse rounded"></div>
              <div className="h-4 w-8 bg-white/20 animate-pulse rounded"></div>
              <div className="h-8 w-8 bg-white/20 animate-pulse rounded"></div>
            </div>

            <div className="w-px h-6 bg-white/20" />

            {/* Timer skeletons */}
            <div className="h-12 w-16 bg-white/20 animate-pulse rounded"></div>
            <div className="h-12 w-16 bg-white/20 animate-pulse rounded"></div>

            <div className="w-px h-6 bg-white/20" />

            {/* Control buttons skeleton */}
            <div className="h-8 w-8 bg-white/20 animate-pulse rounded"></div>
            <div className="h-10 w-24 bg-white/20 animate-pulse rounded"></div>
            <div className="h-8 w-20 bg-white/20 animate-pulse rounded"></div>
          </div>
        </div>

        {/* Skeleton for keyboard shortcuts hint */}
        <div className="fixed bottom-4 left-4">
          <div className="space-y-1">
            <div className="h-3 w-48 bg-white/10 animate-pulse rounded"></div>
            <div className="h-3 w-40 bg-white/10 animate-pulse rounded"></div>
          </div>
        </div>
      </div>
    )
}
