"use client"

import { useLocalization } from "@/app/context/LocalizationContext"
import { useState, useRef, useEffect } from "react"
import Image from "next/image"
import { SearchInput } from "@/app/components/ui/search-input"
import { ArrowLeft } from "@/app/components/ui/icons"
import { Button } from "@/app/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { useRouter, useSearchParams } from "next/navigation"
import { navigateOrAssign } from "@/lib/navigation/stale-router"
import { buildNavItemHref, type AreaNavItem } from "@/app/config/navigation-areas"
import { LAUNCHER_VIEWS } from "@/app/config/launcher-groups"
import { cn } from "@/lib/utils"
import { LauncherPanel } from "./launcher-panel"

interface NavigationPageProps {
  isOverlay?: boolean
  onClose?: () => void
}

export default function NavigationPage({ isOverlay, onClose }: NavigationPageProps) {
  const { t } = useLocalization()
  const router = useRouter()
  const searchParams = useSearchParams()
  const [searchQuery, setSearchQuery] = useState("")
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // Only auto-focus on desktop to prevent mobile keyboard from popping up
    if (inputRef.current && window.innerWidth > 768) {
      inputRef.current.focus()
    }
  }, [])

  const handleBack = () => {
    if (onClose) {
      onClose()
    } else {
      if (searchParams?.get("showTour") === "true") {
        router.push("/dashboard?tab=overview")
      } else {
        router.back()
      }
    }
  }

  const handleTileClick = (item: AreaNavItem) => {
    navigateOrAssign(router, buildNavItemHref(item, searchParams))
    if (onClose) {
      onClose()
    }
  }

  return (
    <Tabs defaultValue="role" className={cn(
      "flex-1 min-w-0 w-full flex flex-col min-h-[100dvh]", 
      isOverlay ? "bg-transparent overflow-y-auto h-full" : "bg-muted/30"
    )}>
      <header className={cn(
        "flex-none sticky top-0 z-[200]",
        "border-b dark:border-white/5 border-black/5",
        isOverlay 
          ? "bg-background/60 backdrop-blur-3xl" 
          : "bg-background/70 backdrop-blur-sm"
      )}>
        <div className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-1 px-2 py-2 sm:gap-2 sm:px-4 md:min-h-16 md:grid-cols-[minmax(0,1fr)_minmax(0,auto)_auto] lg:px-8 xl:grid-cols-[1fr_auto_1fr]">
          <div className="flex min-w-0 items-center gap-1 md:gap-2">
            <Button 
              variant="ghost" 
              size="sm" 
              onClick={handleBack}
              className="max-sm:h-11 max-sm:w-11 max-sm:p-0 gap-2 text-muted-foreground hover:text-foreground font-inter"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="sr-only sm:not-sr-only">{t("common.back") === "common.back" ? "Back" : t("common.back")}</span>
            </Button>
            <picture className="shrink-0">
              <source media="(max-width: 1023px)" srcSet="/images/isotipo.svg" />
              <Image src="/images/combination_mark.png" alt="Makinari" width={128} height={16}
                className="h-6 w-6 object-contain dark:brightness-0 dark:invert lg:h-4 lg:w-32" />
            </picture>
          </div>
          
          <div className="col-span-2 row-start-2 min-w-0 md:col-span-1 md:col-start-2 md:row-start-1">
            <SearchInput 
              ref={inputRef}
              data-command-k-input
              placeholder={t("common.search") === "common.search" ? "Search..." : t("common.search")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="rounded-full pr-14 bg-background border-border focus:border-muted-foreground/20 focus:ring-muted-foreground/20"
              containerClassName="w-full max-w-full md:w-[280px] lg:w-[400px]"
              alwaysExpanded={true}
            />
          </div>

          <TabsList aria-label={t("appsLauncher.groupBy")} className="col-start-2 row-start-1 max-w-full justify-self-end overflow-x-auto justify-start md:col-start-3">
            {LAUNCHER_VIEWS.map(view => (
              <TabsTrigger key={view} value={view} className="px-1.5 sm:px-3">{t(`appsLauncher.${view}`)}</TabsTrigger>
            ))}
          </TabsList>
        </div>
      </header>
      <div className="flex-1 px-4 sm:px-8 md:px-12 lg:px-16 xl:px-24 2xl:px-32 py-6 w-full">
        {LAUNCHER_VIEWS.map(view => (
          <TabsContent key={view} value={view} className="mt-0">
            <LauncherPanel view={view} searchQuery={searchQuery} onOpen={handleTileClick} />
          </TabsContent>
        ))}
      </div>
    </Tabs>
  )
}
